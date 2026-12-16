import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Bell, BookUser, Loader2, Paperclip, PenLine, RefreshCw, Reply, Search, Send, Trash2, X } from "lucide-react";
import type { ContactRequest, MailAddress, MailCounts, MailFolder, MailMessage, MailPage, MailSummary, RequestsApi } from "@/admin/api";
import { hasRemoteImages, safeMailHtml } from "@/admin/mailHtml";
import { countNotices, fullName, isAlert, isNotice, isOwnCopy, patientNames, STATUS_BADGE, STATUS_LABEL, useRequests } from "@/admin/inbox";
import { mailErrorOr, sentNotice, SIGNATURE } from "@/admin/messages";
import { buildPatients, type Patient } from "@/admin/patientList";
import { ExpiredRequests, RequestDetail } from "@/admin/Requests";

// Scheda Messaggi: in un solo elenco le richieste dal sito e la posta di
// info@jerardaceglia.it. Le email restano su Aruba: qui si leggono al momento e
// non si salva nulla, né nel database né nel browser.

const FOLDERS: { id: MailFolder; label: string }[] = [
  { id: "inbox", label: "In arrivo" },
  { id: "sent", label: "Inviate" },
  { id: "junk", label: "Spam" },
  { id: "trash", label: "Cestino" },
];
type View = "all" | "site" | "mail" | "alerts" | "closed";
type Item = { date: string; r: ContactRequest; m?: undefined } | { date: string; m: MailSummary; r?: undefined };
const MAX_TEXT = 20_000; // uguale a supabase/functions/mailbox
const MAX_FILES = 5_000_000;
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

const dateFmt = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const fullFmt = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "full", timeStyle: "short" });
const sizeText = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
// Errore di lettura: non riguarda un invio, quindi mai «non so se è partita».
const readError = (e: unknown) => {
  const code = (e as Error).message;
  if (code === "mail_auth") return "La casella ha rifiutato la password. Se è stata cambiata di recente va aggiornata anche su Supabase.";
  if (code === "too_large") return "Allegato troppo grande per scaricarlo da qui: usa la webmail di Aruba.";
  return mailErrorOr(["message_gone", "folder_missing", "forbidden"].includes(code) ? code : "mailbox_unavailable");
};

type Draft = { to: string; subject: string; text: string; reply?: { folder: MailFolder; uid: number } };

const secondary =
  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border bg-white border-stone-300 hover:border-sage-400 disabled:opacity-60";

const danger = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm bg-red-700 text-white hover:bg-red-800 disabled:opacity-60";

export default function Mail({
  api,
  newCount,
  onRequests,
  onUnread,
}: {
  api: RequestsApi;
  newCount: number; // richieste nuove
  onRequests: () => void; // una richiesta è cambiata
  onUnread: (n: number) => void;
}) {
  const requests = useRequests(api, newCount, onRequests);
  const [view, setView] = useState<View>("all"); // filtro della posta in arrivo
  const [requestId, setRequestId] = useState<string | null>(null);
  // Risposte alle richieste non ancora inviate. Restano solo nella memoria della pagina.
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [mailChange, setMailChange] = useState(0);
  // Gli indirizzi dei pazienti si mostrano con nome e cognome. Se gli appuntamenti non
  // si leggono, restano gli indirizzi.
  const [names, setNames] = useState<Map<string, string>>(() => new Map());
  const known = useRef(names);
  const notices = useRef({ total: 0, unseen: 0 }); // avvisi automatici, tolti dai conteggi
  const [folder, setFolder] = useState<MailFolder>("inbox");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<MailPage | null>(null);
  const [next, setNext] = useState<number | null>(null); // da dove riprende «Mostra altri»
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [openUid, setOpenUid] = useState<number | null>(null);
  const [openIn, setOpenIn] = useState<MailFolder>("inbox"); // cartella del messaggio aperto
  const [message, setMessage] = useState<MailMessage | null>(null);
  const [working, setWorking] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [counts, setCounts] = useState<MailCounts | null>(null);
  const [ask, setAsk] = useState<"one" | "all" | null>(null); // conferma prima di eliminare
  const latest = useRef(0); // scarta le risposte arrivate in ritardo
  const opening = useRef(0);

  useEffect(() => {
    let alive = true;
    api.listBookings().then(
      (rows) => {
        if (!alive) return;
        known.current = patientNames(rows);
        setNames(known.current);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api]);
  const person = (a: MailAddress) => names.get(a.address.trim().toLowerCase()) || a.name;
  const who = (a: MailAddress | null | undefined) => (a && (person(a) || a.address)) || "Mittente sconosciuto";
  const full = (a: MailAddress) => (person(a) ? `${person(a)} <${a.address}>` : a.address);

  const showCounts = useCallback(
    (c: MailCounts) => {
      const inbox = {
        total: Math.max(0, c.inbox.total - notices.current.total),
        unseen: Math.max(0, c.inbox.unseen - notices.current.unseen),
      };
      setCounts({ ...c, inbox });
      onUnread(inbox.unseen);
    },
    [onUnread],
  );
  const load = useCallback(
    async (offset = 0) => {
      const turn = ++latest.current;
      setLoading(true);
      setError("");
      try {
        // Nelle email può esserci solo l'indirizzo: cercando il nome di un paziente si
        // cerca anche quello.
        const q = query.toLowerCase();
        const addresses = q ? [...known.current].filter(([a, name]) => name.toLowerCase().includes(q) && !a.includes(q)).map(([a]) => a) : [];
        const [lists, found] = await Promise.all([
          Promise.all([query, ...addresses.slice(0, 3)].map((term) => api.mailList(folder, offset, term))),
          folder === "inbox" && !offset && !query ? countNotices(api).catch(() => null) : null,
        ]);
        if (found) notices.current = found;
        if (turn !== latest.current) return;
        showCounts(lists[0].counts);
        const more = lists.some((l) => l.messages.length > 0 && offset + l.messages.length < l.total);
        setNext(more ? offset + Math.max(...lists.map((l) => l.messages.length)) : null);
        setPage((old) => {
          const all = new Map((offset && old ? old.messages : []).map((m) => [m.uid, m]));
          for (const m of lists.flatMap((l) => l.messages)) if (!all.has(m.uid)) all.set(m.uid, m);
          return { ...lists[0], messages: [...all.values()] };
        });
      } catch (e) {
        if (turn === latest.current) setError(readError(e));
      } finally {
        if (turn === latest.current) setLoading(false);
      }
    },
    [api, folder, query, showCounts],
  );

  useEffect(() => {
    setPage(null);
    void load();
  }, [load]);

  const close = () => {
    opening.current++;
    setOpenUid(null);
    setMessage(null);
    setAsk(null);
  };
  const changeFolder = (f: MailFolder) => {
    close();
    setRequestId(null);
    setNotice("");
    setFolder(f);
  };
  const patch = (uid: number, change: Partial<MailSummary>) =>
    setPage((p) => p && { ...p, messages: p.messages.map((m) => (m.uid === uid ? { ...m, ...change } : m)) });

  const open = async (m: MailSummary, from: MailFolder) => {
    const turn = ++opening.current;
    setOpenUid(m.uid);
    setOpenIn(from);
    setMessage(null);
    setAsk(null);
    setNotice("");
    setError("");
    try {
      const read = await api.mailRead(from, m.uid);
      if (turn !== opening.current) return;
      setMessage(read);
      if (from === folder) patch(m.uid, { seen: true });
      if (!m.seen) api.mailCounts().then(showCounts, () => undefined);
    } catch (e) {
      if (turn !== opening.current) return;
      setOpenUid(null);
      setError(readError(e));
    }
  };

  // Sposta o segna da leggere: poi si torna all'elenco aggiornato.
  const act = async (run: () => Promise<unknown>, text: string) => {
    setWorking(true);
    setError("");
    try {
      await run();
      close();
      setNotice(text);
      setMailChange((n) => n + 1);
      await load();
    } catch (e) {
      setError(readError(e));
    } finally {
      setWorking(false);
    }
  };

  const saveFile = async (uid: number, file: MailMessage["files"][number]) => {
    setWorking(true);
    setError("");
    try {
      const url = URL.createObjectURL(await api.mailAttachment(openIn, uid, file.part));
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(readError(e));
    } finally {
      setWorking(false);
    }
  };

  const write = (d: Draft) => {
    setNotice("");
    setError("");
    setDraft(d);
    window.scrollTo(0, 0);
  };
  const reply = (m: MailMessage) => {
    const to = openIn === "sent" ? m.to : m.replyTo.length ? m.replyTo : m.from ? [m.from] : [];
    write({
      to: to.map((a) => a.address).join(", "),
      subject: /^\s*re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`.trim(),
      text: `\n\n${SIGNATURE}`,
      reply: { folder: openIn, uid: m.uid },
    });
  };

  const rows = requests.rows ?? [];
  const request = rows.find((r) => r.id === requestId) ?? null;
  const openRequests = rows.filter((r) => r.status !== "closed");
  const closedRequests = rows.filter((r) => r.status === "closed");
  const newOnes = openRequests.filter((r) => r.status === "new").length;
  const q = query.toLowerCase();
  const inInbox = folder === "inbox";
  const withMail = !inInbox || view === "all" || view === "mail" || view === "alerts";
  const withRequests = inInbox && view !== "mail" && view !== "alerts";
  // Un solo elenco, dal più recente. Se le richieste non si leggono, gli avvisi restano visibili.
  const items: Item[] = [
    ...(withRequests ? (view === "closed" ? closedRequests : openRequests) : [])
      .filter((r) => !q || `${fullName(r)} ${r.email} ${r.phone ?? ""}`.toLowerCase().includes(q))
      .map((r) => ({ date: r.created_at, r })),
    ...(withMail ? page?.messages ?? [] : [])
      .filter((m) => !inInbox || !requests.rows || !isNotice(m))
      .filter((m) => !inInbox || view === "all" || isAlert(m) === (view === "alerts"))
      .map((m) => ({ date: m.date, m })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const views: { id: View; label: string }[] = [
    { id: "all", label: "Tutto" },
    { id: "site", label: `Richieste dal sito (${openRequests.length})` },
    { id: "mail", label: "Email" },
    { id: "alerts", label: "Notifiche" },
    { id: "closed", label: `Richieste chiuse (${closedRequests.length})` },
  ];
  const alert = !!message && openIn !== "sent" && isAlert(message); // il messaggio aperto è una notifica
  const total = (f: MailFolder) => (counts ? counts[f].total : 0) + (f === "inbox" ? openRequests.length : 0);
  const unseen = (f: MailFolder) => (f === "inbox" ? (counts?.inbox.unseen ?? 0) + newOnes : f === "junk" ? counts?.junk.unseen ?? 0 : 0);
  const waiting = (withMail && loading && !page) || (withRequests && !requests.rows && !requests.error);

  return (
    <main className="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Cartelle">
          {FOLDERS.map((f) => (
            <button
              key={f.id}
              onClick={() => changeFolder(f.id)}
              aria-pressed={folder === f.id}
              className={"px-3 py-1.5 rounded-full text-sm whitespace-nowrap " + (folder === f.id ? "bg-sage-700 text-white" : "hover:bg-stone-200")}
            >
              {f.label}
              {counts && (
                <span className={"ml-1.5 text-xs " + (folder === f.id ? "text-sage-100" : "text-stone-500")} title={`${total(f.id)} messaggi`}>
                  {total(f.id)}
                </span>
              )}
              {unseen(f.id) > 0 && (
                <span className="ml-1.5 inline-block min-w-5 px-1.5 rounded-full bg-clay-500 text-white text-xs leading-5 text-center" title={`${unseen(f.id)} da leggere`}>
                  {unseen(f.id)}
                  <span className="sr-only"> da leggere</span>
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            void load();
            void requests.load();
            setMailChange((n) => n + 1);
            onRequests();
          }}
          disabled={loading} className="p-2 text-stone-600 hover:text-stone-900" aria-label="Aggiorna" title="Aggiorna">
          <RefreshCw className={"w-4 h-4 " + (loading ? "animate-spin" : "")} />
        </button>
        <button
          onClick={() => write({ to: "", subject: "", text: `\n\n${SIGNATURE}` })}
          className="sm:ml-auto inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm bg-sage-700 text-white hover:bg-sage-800"
        >
          <PenLine className="w-4 h-4" /> Nuova email
        </button>
      </div>

      {[error, requests.error].filter(Boolean).map((text) => (
        <p key={text} role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {text}
        </p>
      ))}
      {requests.expired > 0 && (
        <ExpiredRequests
          count={requests.expired}
          busy={requests.busy}
          onPurge={() => void requests.run(() => api.deleteExpired(), "Le richieste scadute non sono state eliminate.")}
        />
      )}
      {notice && (
        <p role="status" className="text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-4 py-3">
          {notice}
        </p>
      )}

      {draft && (
        <Compose
          key={draft.reply ? `${draft.reply.folder}-${draft.reply.uid}` : "new"}
          api={api}
          draft={draft}
          onClose={() => setDraft(null)}
          onSent={(text) => {
            if (draft.reply?.folder === folder) patch(draft.reply.uid, { answered: true });
            setDraft(null);
            setNotice(text);
            setMailChange((n) => n + 1);
            if (folder === "sent") void load();
            else api.mailCounts().then(showCounts, () => undefined);
          }}
        />
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 items-start">
        <section aria-label="Messaggi" className={"space-y-3 " + (openUid !== null || request ? "hidden md:block" : "")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              close();
              setRequestId(null);
              setQuery(typed.trim());
            }}
            className="relative"
          >
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              autoComplete="off"
              maxLength={100}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                if (!e.target.value) setQuery("");
              }}
              aria-label="Cerca per persona o oggetto, poi premi Invio"
              placeholder="Cerca persona o oggetto, poi Invio"
              className="w-full rounded-lg border border-stone-300 pl-9 pr-3 py-2 bg-white text-sm"
            />
          </form>
          {inInbox && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtra i messaggi in arrivo">
              {views.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setView(v.id)}
                  aria-pressed={view === v.id}
                  className={
                    "px-2.5 py-1 rounded-full text-xs border " +
                    (view === v.id ? "bg-sage-100 border-sage-300 text-sage-900" : "bg-white border-stone-300 hover:border-sage-400")
                  }
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}
          {inInbox && page?.messages.some(isOwnCopy) && (
            <div className="text-sm bg-sage-50 border border-sage-200 rounded-lg px-3 py-2 flex flex-wrap items-center gap-2">
              <span>Qui ci sono copie di email che hai inviato tu.</span>
              <button className={secondary} disabled={working} onClick={() => void act(() => api.mailTidy(), "Copie spostate tra le inviate.")}>
                Spostale tra le inviate
              </button>
            </div>
          )}
          {folder === "trash" && !!counts?.trash.total && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {ask === "all" ? (
                <>
                  <span>
                    {counts.trash.total === 1 ? "Eliminare per sempre il messaggio nel cestino?" : `Eliminare per sempre tutti i ${counts.trash.total} messaggi del cestino?`} Non si
                    può annullare.
                  </span>
                  <button className={danger} disabled={working} onClick={() => void act(() => api.mailEmptyTrash(), "Cestino svuotato.")}>
                    Sì, elimina tutto
                  </button>
                  <button className={secondary} disabled={working} onClick={() => setAsk(null)}>
                    No
                  </button>
                </>
              ) : (
                <button className={secondary} disabled={working} onClick={() => setAsk("all")}>
                  <Trash2 className="w-4 h-4" /> Svuota il cestino
                </button>
              )}
            </div>
          )}
          {items.length > 0 && (
            <ul className="bg-white rounded-xl border border-stone-200 divide-y divide-stone-100 overflow-hidden">
              {items.map(({ r, m }) => {
                const active = r ? requestId === r.id : openUid === m.uid && openIn === folder;
                const fresh = r ? r.status === "new" : !m.seen;
                // Notifica del sito: in evidenza cosa è successo, non chi scrive.
                const alert = !!m && folder !== "sent" && isAlert(m);
                const sent = !!m && (folder === "sent" || isOwnCopy(m));
                return (
                  <li key={r ? r.id : m.uid}>
                    <button
                      onClick={() => {
                        if (r) {
                          close();
                          setNotice("");
                          setRequestId(r.id);
                        } else {
                          setRequestId(null);
                          void open(m, folder);
                        }
                      }}
                      aria-current={active || undefined}
                      className={"w-full text-left px-4 py-3 hover:bg-stone-50 " + (active ? "bg-sage-50" : "")}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={"truncate " + (fresh ? "font-semibold" : "")}>
                          {fresh && <span className="inline-block w-2 h-2 mr-2 rounded-full bg-clay-500 align-middle" />}
                          {alert && <Bell className="inline-block w-4 h-4 mr-1.5 -mt-0.5 text-stone-500" aria-hidden="true" />}
                          {r ? fullName(r) : alert ? m.subject || "(senza oggetto)" : sent ? `A ${m.to.map(who).join(", ")}` : who(m.from)}
                        </span>
                        <span className="text-xs text-stone-500 whitespace-nowrap">{dateFmt.format(new Date(r ? r.created_at : m.date))}</span>
                      </span>
                      <span className={"flex items-center gap-1.5 text-sm " + (fresh ? "font-medium" : "text-stone-600")}>
                        {m?.answered && <Reply className="w-3.5 h-3.5 shrink-0 text-sage-700" aria-label="Hai risposto" />}
                        <span className="truncate">
                          {r ? [r.service, r.consultation_mode].filter(Boolean).join(" · ") || "Richiesta di contatto" : alert ? "Avviso automatico del sito" : m.subject || "(senza oggetto)"}
                        </span>
                        {!!m?.files && <Paperclip className="w-3.5 h-3.5 shrink-0 text-stone-500" aria-label="Con allegati" />}
                        {inInbox && (
                          <span
                            className={
                              "ml-auto text-xs font-normal rounded-full px-2 py-0.5 whitespace-nowrap " +
                              (r ? STATUS_BADGE[r.status] : alert ? "border border-stone-300 text-stone-600" : "bg-stone-100 text-stone-600")
                            }
                          >
                            {r ? `Dal sito · ${STATUS_LABEL[r.status].toLowerCase()}` : alert ? "Notifica" : sent ? "Inviata da te" : "Email"}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {waiting ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
            </div>
          ) : (
            items.length === 0 &&
            (page || !withMail) && (
              <p className="text-sm text-stone-500">{query ? "Nessun messaggio trovato." : withMail && next !== null ? "Nessuno tra i messaggi più recenti: premi «Mostra altri»." : "Nessun messaggio qui."}</p>
            )
          )}
          {withMail && page && next !== null && (
            <button onClick={() => void load(next)} disabled={loading} className={secondary}>
              {loading && <Loader2 className="w-4 h-4 animate-spin" />} Mostra altri
            </button>
          )}
        </section>

        <section aria-label="Messaggio aperto" className={openUid === null && !request ? "hidden md:block" : ""}>
          {/* Resta aperta sotto all'email scelta tra quelle scambiate, per tornarci. */}
          {request && (
            <div hidden={openUid !== null}>
              <RequestDetail
                key={request.id}
                api={api}
                request={request}
                busy={requests.busy}
                run={requests.run}
                draft={replies[request.id]}
                onDraft={(text) =>
                  setReplies((all) => {
                    const next = { ...all };
                    if (text === null) delete next[request.id];
                    else next[request.id] = text;
                    return next;
                  })
                }
                refresh={mailChange}
                onBack={() => setRequestId(null)}
                onOpenMail={(from, m) => void open(m, from)}
              />
            </div>
          )}
          {openUid === null ? (
            !request && (
            <p className="text-sm text-stone-500 bg-white rounded-xl border border-dashed border-stone-300 px-4 py-16 text-center">
              Scegli un messaggio per leggerlo.
            </p>
            )
          ) : (
            <article className="bg-white rounded-xl border border-stone-200 p-4 sm:p-6">
              <button onClick={close} className={(request ? "" : "md:hidden ") + "flex items-center gap-1 text-sm text-stone-500 mb-4"}>
                <ArrowLeft className="w-4 h-4" /> {request ? "Torna alla richiesta" : "Elenco"}
              </button>
              {!message ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
                </div>
              ) : (
                <>
                  <h2 className="text-lg font-medium break-words">{message.subject || "(senza oggetto)"}</h2>
                  {alert ? (
                    <p className="text-sm text-stone-600 mt-1 flex items-center gap-1.5">
                      <Bell className="w-4 h-4 shrink-0" aria-hidden="true" /> Notifica automatica del sito: non ti ha scritto nessuno.
                    </p>
                  ) : (
                  <p className="text-sm text-stone-600 break-words mt-1">
                    Da {message.from ? full(message.from) : "mittente sconosciuto"}
                    <br />A {message.to.map(full).join(", ") || "—"}
                    {message.cc.length > 0 && (
                      <>
                        <br />
                        Cc {message.cc.map(full).join(", ")}
                      </>
                    )}
                  </p>
                  )}
                  <p className="text-xs text-stone-500 mt-1 first-letter:uppercase">{fullFmt.format(new Date(message.date))}</p>
                  <div className="flex flex-wrap gap-2 my-4">
                    {!alert && (
                      <button className={secondary} onClick={() => reply(message)}>
                        <Reply className="w-4 h-4" /> {openIn === "sent" ? "Scrivi ancora" : "Rispondi"}
                      </button>
                    )}
                    {openIn !== "sent" && (
                      <button
                        className={secondary}
                        disabled={working}
                        onClick={() => void act(() => api.mailSeen(openIn, message.uid, false), "Messaggio segnato come da leggere.")}
                      >
                        Segna da leggere
                      </button>
                    )}
                    {(openIn === "trash" || openIn === "junk") && (
                      <button
                        className={secondary}
                        disabled={working}
                        onClick={() => void act(() => api.mailMove(openIn, message.uid, "inbox"), "Messaggio spostato in arrivo.")}
                      >
                        Sposta in arrivo
                      </button>
                    )}
                    {openIn !== "trash" && (
                      <button
                        className={secondary}
                        disabled={working}
                        onClick={() => void act(() => api.mailMove(openIn, message.uid, "trash"), "Messaggio spostato nel cestino.")}
                      >
                        <Trash2 className="w-4 h-4" /> Nel cestino
                      </button>
                    )}
                    {openIn === "trash" && ask !== "one" && (
                      <button className={secondary} disabled={working} onClick={() => setAsk("one")}>
                        <Trash2 className="w-4 h-4" /> Elimina per sempre
                      </button>
                    )}
                    {openIn === "trash" && ask === "one" && (
                      <span className="flex flex-wrap items-center gap-2 text-sm">
                        Eliminare per sempre? Non si può annullare.
                        <button className={danger} disabled={working} onClick={() => void act(() => api.mailDelete(message.uid), "Messaggio eliminato per sempre.")}>
                          Sì, elimina
                        </button>
                        <button className={secondary} disabled={working} onClick={() => setAsk(null)}>
                          No
                        </button>
                      </span>
                    )}
                  </div>
                  {message.files.length > 0 && (
                    <ul className="flex flex-wrap gap-2 mb-4">
                      {message.files.map((f) => (
                        <li key={f.part} className="max-w-full">
                          <button
                            className={secondary + " max-w-full"}
                            disabled={working}
                            title="Scarica. Apri gli allegati solo se conosci chi scrive."
                            onClick={() => void saveFile(message.uid, f)}
                          >
                            <Paperclip className="w-4 h-4 shrink-0" />
                            <span className="truncate">{f.name}</span>
                            <span className="text-xs text-stone-500 whitespace-nowrap">{sizeText(f.size)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Body key={message.uid} message={message} />
                </>
              )}
            </article>
          )}
        </section>
      </div>
    </main>
  );
}

function Body({ message }: { message: MailMessage }) {
  const [images, setImages] = useState(false);
  const [height, setHeight] = useState(300);
  if (message.html === null) {
    return <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{message.text?.trim() || "(messaggio vuoto)"}</p>;
  }
  return (
    <>
      {!images && hasRemoteImages(message.html) && (
        <p className="text-xs text-stone-600 bg-stone-100 rounded-lg px-3 py-2 mb-3">
          Immagini esterne nascoste: caricandole chi scrive può sapere che hai aperto l'email.{" "}
          <button onClick={() => setImages(true)} className="underline underline-offset-2">
            Mostra le immagini
          </button>
        </p>
      )}
      {/* Senza allow-scripts: nell'email non gira alcun codice. allow-same-origin
          serve solo a misurarne l'altezza. */}
      <iframe
        title="Testo dell'email"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={safeMailHtml(message.html, images)}
        onLoad={(e) => setHeight(Math.min(20_000, (e.currentTarget.contentDocument?.documentElement.scrollHeight ?? 300) + 16))}
        style={{ height }}
        className="w-full border-0"
      />
    </>
  );
}

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const splitAddresses = (text: string) => [...new Set(text.split(/[,;\s]+/).filter(Boolean))];

// Rubrica: i pazienti con un'email, presi dagli appuntamenti. Non è un altro archivio.
function AddressBook({ api, selected, onToggle }: { api: RequestsApi; selected: string[]; onToggle: (address: string) => void }) {
  const [people, setPeople] = useState<Patient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    let alive = true;
    api.listBookings().then(
      (rows) => alive && setPeople(buildPatients(rows, Date.now()).filter((p) => p.email)),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [api]);
  if (failed) return <p className="text-red-700">Non riesco a leggere i pazienti. Chiudi e riapri la rubrica.</p>;
  if (!people) return <Loader2 className="w-5 h-5 animate-spin text-sage-600" />;
  const q = filter.trim().toLowerCase();
  const shown = people.filter((p) => `${p.name} ${p.surname} ${p.email}`.toLowerCase().includes(q));
  return (
    <div className="rounded-lg border border-stone-300 bg-white p-2 space-y-2">
      <input
        type="search"
        autoComplete="off"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        aria-label="Cerca nella rubrica"
        placeholder="Cerca un paziente"
        className="w-full rounded-lg border border-stone-300 px-3 py-1.5"
      />
      {shown.length === 0 && <p className="px-2 text-stone-500">{q ? "Nessun paziente trovato." : "Nessun paziente con un'email."}</p>}
      <ul className="max-h-56 overflow-y-auto">
        {shown.map((p) => (
          <li key={p.key}>
            <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-sage-50 cursor-pointer">
              <input
                type="checkbox"
                checked={selected.some((a) => a.toLowerCase() === p.email!.toLowerCase())}
                onChange={() => onToggle(p.email!)}
                className="shrink-0"
              />
              <span className="min-w-0 break-words">
                {p.name} {p.surname} <span className="text-xs text-stone-500 break-all">{p.email}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Compose({
  api,
  draft,
  onClose,
  onSent,
}: {
  api: RequestsApi;
  draft: Draft;
  onClose: () => void;
  onSent: (notice: string) => void;
}) {
  const [to, setTo] = useState(draft.to);
  const [subject, setSubject] = useState(draft.subject);
  const [text, setText] = useState(draft.text);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [askClose, setAskClose] = useState(false);
  const [book, setBook] = useState(false);
  const [hidden, setHidden] = useState(true);
  const addresses = splitAddresses(to);
  const toggle = (address: string) => {
    const same = (a: string) => a.toLowerCase() === address.toLowerCase();
    setTo((addresses.some(same) ? addresses.filter((a) => !same(a)) : [...addresses, address]).join(", "));
  };
  const changed = to !== draft.to || subject !== draft.subject || text !== draft.text || files.length > 0;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!addresses.length || addresses.some((a) => !ADDRESS.test(a))) return setError("Controlla l'indirizzo del destinatario.");
    if (addresses.length > 10) return setError("Al massimo 10 destinatari.");
    if (!subject.trim()) return setError("Scrivi l'oggetto.");
    if (text.trim() === "" || text.trim() === SIGNATURE) return setError("Scrivi il testo del messaggio.");
    if (files.length > 10) return setError("Al massimo 10 allegati.");
    if (files.reduce((n, f) => n + f.size, 0) > MAX_FILES) return setError(mailErrorOr("too_large"));
    if (files.some((f) => f.size === 0)) return setError("Uno degli allegati è vuoto: toglilo.");
    setBusy(true);
    setError("");
    try {
      const attached = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, data: await readBase64(f) })));
      const { saved } = await api.mailSend({ to: addresses, subject: subject.trim(), text, files: attached, hidden, reply: draft.reply });
      onSent(sentNotice(addresses.join(", "), saved));
    } catch (err) {
      setError(mailErrorOr((err as Error).message));
      setBusy(false);
    }
  };

  const field = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200";
  return (
    <form onSubmit={send} noValidate className="rounded-xl border border-sage-300 bg-sage-50 p-4 text-sm space-y-3">
      <p className="font-medium">
        {draft.reply ? "Rispondi" : "Nuova email"}
        <span className="block text-xs font-normal text-stone-600">Da info@jerardaceglia.it, con la grafica dello studio.</span>
      </p>
      <label className="block">
        <span className="block text-xs text-stone-600 mb-1">A (più indirizzi separati da virgola)</span>
        <input type="text" inputMode="email" autoComplete="off" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} className={field} />
      </label>
      <button type="button" disabled={busy} aria-expanded={book} onClick={() => setBook(!book)} className={secondary}>
        <BookUser className="w-4 h-4" /> {book ? "Chiudi la rubrica" : "Scegli dai pazienti"}
      </button>
      {book && <AddressBook api={api} selected={addresses} onToggle={toggle} />}
      {addresses.length > 1 && (
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" checked={hidden} disabled={busy} onChange={(e) => setHidden(e.target.checked)} className="mt-1 shrink-0" />
          <span>
            Nascondi gli indirizzi
            <span className="block text-xs text-stone-600">
              {hidden ? "Ognuno riceve l'email senza vedere gli altri destinatari." : "Attenzione: ogni destinatario vede gli indirizzi di tutti gli altri."}
            </span>
          </span>
        </label>
      )}
      <label className="block">
        <span className="block text-xs text-stone-600 mb-1">Oggetto</span>
        <input type="text" maxLength={150} value={subject} disabled={busy} onChange={(e) => setSubject(e.target.value)} className={field} />
      </label>
      <label className="block">
        <span className="block text-xs text-stone-600 mb-1">Testo</span>
        <textarea rows={10} maxLength={MAX_TEXT} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} className={field} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className={secondary + " cursor-pointer focus-within:ring-2 focus-within:ring-sage-300"}>
          <Paperclip className="w-4 h-4" /> Allega
          <input
            type="file"
            multiple
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const added = Array.from(e.target.files ?? []);
              setFiles((old) => [...old, ...added]);
              e.target.value = "";
            }}
          />
        </label>
        {files.map((f, i) => (
          <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 max-w-full rounded-full bg-white border border-stone-200 px-3 py-1">
            <span className="truncate">{f.name}</span>
            <span className="text-xs text-stone-500 whitespace-nowrap">{sizeText(f.size)}</span>
            <button type="button" disabled={busy} aria-label={`Togli ${f.name}`} onClick={() => setFiles((old) => old.filter((_, n) => n !== i))}>
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-sage-700 text-white hover:bg-sage-800 disabled:opacity-60">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Invia
        </button>
        {askClose ? (
          <>
            <span>Il testo scritto va perso. Chiudere?</span>
            <button type="button" className={secondary} onClick={onClose}>
              Sì, chiudi
            </button>
            <button type="button" className={secondary} onClick={() => setAskClose(false)}>
              No
            </button>
          </>
        ) : (
          <button type="button" disabled={busy} className={secondary} onClick={() => (changed ? setAskClose(true) : onClose())}>
            Annulla
          </button>
        )}
      </div>
    </form>
  );
}
