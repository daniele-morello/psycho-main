import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2, Mail, Phone, RefreshCw, Send, Trash2 } from "lucide-react";
import { REPLY_MAX, type ContactRequest, type RequestStatus, type RequestsApi } from "@/admin/api";

const STATUS_LABEL: Record<RequestStatus, string> = {
  new: "Nuova",
  contacted: "Ricontattata",
  closed: "Chiusa",
};
const STATUS_BADGE: Record<RequestStatus, string> = {
  new: "bg-clay-100 text-clay-800",
  contacted: "bg-sage-100 text-sage-800",
  closed: "bg-stone-200 text-stone-600",
};
type Filter = RequestStatus | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "new", label: "Nuove" },
  { value: "contacted", label: "Ricontattate" },
  { value: "closed", label: "Chiuse" },
  { value: "all", label: "Tutte" },
];

const dateFormat = new Intl.DateTimeFormat("it-IT", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const formatDate = (iso: string) => dateFormat.format(new Date(iso));
const fullName = (r: ContactRequest) => [r.name, r.surname].filter(Boolean).join(" ");

// Risposta scritta qui: parte dalla casella dello studio su Aruba tramite la
// funzione reply-request. Non passa da Resend e il testo non viene salvato nel
// database. In alternativa si apre nel programma di posta (link mailto).
const REPLY_SUBJECT = "La tua richiesta di contatto – Dr.ssa Ceglia";
const REPLY_ERRORS: Record<string, string> = {
  mail_not_configured: "L'invio dall'area riservata non è ancora configurato. Usa il programma di posta.",
  mail_auth:
    "Risposta non inviata: la casella ha rifiutato la password. Se è stata cambiata di recente va aggiornata anche su Supabase.",
  mail_rejected: "Risposta non inviata: l'indirizzo è stato rifiutato. Controlla che sia scritto bene.",
  not_found: "Risposta non inviata: la richiesta non esiste più.",
};
const REPLY_UNCERTAIN =
  "Non so dire se la risposta è partita. Prima di riprovare controlla se ne è arrivata una copia in info@jerardaceglia.it.";

function replyText(r: ContactRequest): string {
  return [
    `Gentile ${r.name},`,
    "",
    "grazie per avermi contattata.",
    "",
    "",
    "",
    "Cordiali saluti,",
    "Dr.ssa Jerarda Damaris Ceglia",
  ].join("\n");
}
const replyLink = (r: ContactRequest, text: string) =>
  `mailto:${r.email}?subject=${encodeURIComponent(REPLY_SUBJECT)}&body=${encodeURIComponent(text.replace(/\n/g, "\r\n"))}`;

export default function Requests({
  api,
  newCount,
  onChange,
}: {
  api: RequestsApi;
  newCount: number; // numeretto del menu: se cambia, l'elenco si rilegge
  onChange: () => void;
}) {
  const [rows, setRows] = useState<ContactRequest[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("new");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expired, setExpired] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [askContacted, setAskContacted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bozze aperte, una per richiesta. Restano solo nella memoria della pagina.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replyError, setReplyError] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [list, expiredCount] = await Promise.all([api.list(), api.countExpired()]);
      setRows(list);
      setExpired(expiredCount);
    } catch {
      setError("Non è stato possibile caricare le richieste. Riprova o esci e rientra.");
      setRows((prev) => prev ?? []);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load, newCount]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { new: 0, contacted: 0, closed: 0, all: 0 };
    rows?.forEach((r) => {
      c[r.status] += 1;
      c.all += 1;
    });
    return c;
  }, [rows]);

  const visible = useMemo(
    () => (rows ?? []).filter((r) => filter === "all" || r.status === filter),
    [rows, filter],
  );
  const selected = rows?.find((r) => r.id === selectedId) ?? null;
  const draft = selected ? drafts[selected.id] : undefined;

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
      onChange();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = (status: RequestStatus) =>
    selected && run(() => api.setStatus(selected.id, status), "Lo stato non è stato aggiornato.");

  const setDraft = (id: string, text: string | null) =>
    setDrafts((d) => {
      const next = { ...d };
      if (text === null) delete next[id];
      else next[id] = text;
      return next;
    });

  const sendReply = async (r: ContactRequest, text: string) => {
    setBusy(true);
    setReplyError("");
    const code = await api.reply(r.id, text).then((x) => x.code, () => "error");
    setBusy(false);
    if (code) return setReplyError(REPLY_ERRORS[code] ?? REPLY_UNCERTAIN);
    setDraft(r.id, null);
    setSentTo(r.id);
    if (r.status === "new") {
      await run(
        () => api.setStatus(r.id, "contacted"),
        "La risposta è stata inviata, ma lo stato non è stato aggiornato: segnala tu come Ricontattata.",
      );
    }
  };

  const remove = () =>
    selected &&
    run(async () => {
      await api.remove(selected.id);
      setSelectedId(null);
      setConfirmDelete(false);
    }, "La richiesta non è stata eliminata.");

  const purge = () =>
    run(async () => {
      await api.deleteExpired();
      setSelectedId(null);
      setConfirmPurge(false);
    }, "Le richieste scadute non sono state eliminate.");

  if (rows === null) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
      </div>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-4 py-6">
      {expired > 0 && (
        <div className="mb-5 rounded-xl border border-clay-300 bg-clay-50 px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <p>
            <strong>{expired}</strong>{" "}
            {expired === 1 ? "richiesta ha superato" : "richieste hanno superato"} i tempi di
            conservazione (chiuse da più di 6 mesi, o ricevute da più di 12 mesi).
          </p>
          {!confirmPurge ? (
            <button
              onClick={() => setConfirmPurge(true)}
              className="shrink-0 px-4 py-2 rounded-full bg-clay-600 text-white hover:bg-clay-700"
            >
              Elimina ora
            </button>
          ) : (
            <div className="flex gap-2 shrink-0">
              <button
                onClick={() => void purge()}
                disabled={busy}
                className="px-4 py-2 rounded-full bg-red-700 text-white hover:bg-red-800 disabled:opacity-60"
              >
                Sì, elimina {expired}
              </button>
              <button
                onClick={() => setConfirmPurge(false)}
                className="px-4 py-2 rounded-full border border-stone-300 bg-white"
              >
                Annulla
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mb-5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {error}
        </p>
      )}

      <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-5">
        <section className={selected ? "hidden md:block" : ""} aria-label="Elenco richieste">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                onClick={() => setFilter(f.value)}
                aria-pressed={filter === f.value}
                className={
                  "px-3 py-1.5 rounded-full text-sm border " +
                  (filter === f.value
                    ? "bg-sage-700 text-white border-sage-700"
                    : "bg-white text-stone-700 border-stone-300 hover:border-sage-400")
                }
              >
                {f.label} <span className="opacity-70">{counts[f.value]}</span>
              </button>
            ))}
            <button
              onClick={() => {
                void load();
                onChange();
              }}
              className="ml-auto p-2 text-stone-500 hover:text-stone-800"
              aria-label="Aggiorna"
              title="Aggiorna"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {visible.length === 0 ? (
            <p className="text-sm text-stone-500 bg-white rounded-xl border border-stone-200 px-4 py-8 text-center">
              Nessuna richiesta in questa sezione.
            </p>
          ) : (
            <ul className="space-y-2">
              {visible.map((r) => (
                <li key={r.id}>
                  <button
                    onClick={() => {
                      setSelectedId(r.id);
                      setConfirmDelete(false);
                      setAskContacted(null);
                      setReplyError("");
                      setSentTo(null);
                    }}
                    disabled={busy}
                    className={
                      "w-full text-left bg-white rounded-xl border px-4 py-3 hover:border-sage-400 " +
                      (r.id === selectedId ? "border-sage-500 ring-2 ring-sage-100" : "border-stone-200")
                    }
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium truncate">{fullName(r)}</span>
                      <span className={"text-xs rounded-full px-2 py-0.5 shrink-0 " + STATUS_BADGE[r.status]}>
                        {STATUS_LABEL[r.status]}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      {formatDate(r.created_at)} · {r.service ?? "—"} · {r.consultation_mode ?? "—"}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Dettaglio richiesta" className={selected ? "" : "hidden md:block"}>
          {!selected ? (
            <p className="text-sm text-stone-500 bg-white rounded-xl border border-dashed border-stone-300 px-4 py-16 text-center">
              Seleziona una richiesta per vederne il dettaglio.
            </p>
          ) : (
            <article className="bg-white rounded-2xl border border-stone-200 p-6">
              <button
                onClick={() => setSelectedId(null)}
                className="md:hidden flex items-center gap-1 text-sm text-stone-500 mb-4"
              >
                <ArrowLeft className="w-4 h-4" /> Elenco
              </button>
              <div className="flex items-start justify-between gap-3 mb-1">
                <h2 className="text-xl font-medium">{fullName(selected)}</h2>
                <span className={"text-xs rounded-full px-2 py-0.5 " + STATUS_BADGE[selected.status]}>
                  {STATUS_LABEL[selected.status]}
                </span>
              </div>
              <p className="text-sm text-stone-500 mb-5">Ricevuta il {formatDate(selected.created_at)}</p>

              <div className="flex flex-wrap gap-2 mb-6">
                <button
                  onClick={() => {
                    setSentTo(null);
                    setReplyError("");
                    if (draft === undefined) setDraft(selected.id, replyText(selected));
                  }}
                  aria-expanded={draft !== undefined}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-stone-300 text-sm hover:border-sage-400"
                >
                  <Mail className="w-4 h-4" /> Rispondi a {selected.email}
                </button>
                {selected.phone && (
                  <a
                    href={`tel:${selected.phone}`}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-stone-300 text-sm hover:border-sage-400"
                  >
                    <Phone className="w-4 h-4" /> {selected.phone}
                  </a>
                )}
              </div>

              {sentTo === selected.id && (
                <p role="status" className="mb-6 text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-4 py-3">
                  Risposta inviata a {selected.email}. Una copia arriva nella casella info@jerardaceglia.it, dove
                  riceverai anche l'eventuale risposta.
                </p>
              )}

              {draft !== undefined && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendReply(selected, draft);
                  }}
                  className="mb-6 rounded-xl border border-sage-200 bg-sage-50 px-4 py-4 text-sm"
                >
                  <label htmlFor="reply-text" className="block font-medium mb-1">
                    Risposta a {fullName(selected)}
                  </label>
                  <p className="text-xs text-stone-600 mb-3">
                    Parte da info@jerardaceglia.it. Oggetto: «{REPLY_SUBJECT}».
                  </p>
                  <textarea
                    id="reply-text"
                    value={draft}
                    onChange={(e) => setDraft(selected.id, e.target.value)}
                    required
                    maxLength={REPLY_MAX}
                    rows={10}
                    disabled={busy}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 focus:outline-none focus:border-sage-500 focus:ring-2 focus:ring-sage-200"
                  />
                  {replyError && (
                    <p role="alert" className="mt-2 text-red-700">
                      {replyError}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={busy || !draft.trim() || draft === replyText(selected)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-sage-700 text-white hover:bg-sage-800 disabled:opacity-60"
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Invia
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setDraft(selected.id, null);
                        setReplyError("");
                      }}
                      className="px-4 py-2 rounded-full border border-stone-300 bg-white"
                    >
                      Annulla
                    </button>
                    <a
                      href={replyLink(selected, draft)}
                      onClick={() => {
                        if (selected.status === "new") setAskContacted(selected.id);
                      }}
                      className="ml-auto text-xs text-stone-600 underline underline-offset-2"
                    >
                      Apri nel programma di posta
                    </a>
                  </div>
                </form>
              )}

              {askContacted === selected.id && selected.status === "new" && (
                <div className="mb-6 rounded-xl border border-sage-200 bg-sage-50 px-4 py-3 text-sm">
                  <p className="mb-3">Hai risposto a {fullName(selected)}? Segnare la richiesta come Ricontattata?</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setAskContacted(null);
                        void changeStatus("contacted");
                      }}
                      disabled={busy}
                      className="px-4 py-2 rounded-full bg-sage-700 text-white hover:bg-sage-800 disabled:opacity-60"
                    >
                      Sì, Ricontattata
                    </button>
                    <button
                      onClick={() => setAskContacted(null)}
                      className="px-4 py-2 rounded-full border border-stone-300 bg-white"
                    >
                      Non ancora
                    </button>
                  </div>
                </div>
              )}

              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm mb-6">
                <dt className="text-stone-500">Servizio</dt>
                <dd>{selected.service ?? "—"}</dd>
                <dt className="text-stone-500">Modalità</dt>
                <dd>{selected.consultation_mode ?? "—"}</dd>
                {/* Campo tolto dal modulo il 14/12/2026: resta solo nelle richieste precedenti. */}
                {selected.preferred_time && (
                  <>
                    <dt className="text-stone-500">Orario preferito</dt>
                    <dd>{selected.preferred_time}</dd>
                  </>
                )}
              </dl>

              <h3 className="text-sm font-medium text-stone-700 mb-2">Messaggio</h3>
              {selected.message ? (
                <p className="text-sm whitespace-pre-wrap break-words bg-stone-50 rounded-lg px-4 py-3 mb-6">
                  {selected.message}
                </p>
              ) : (
                <p className="text-sm text-stone-400 italic mb-6">Nessun messaggio.</p>
              )}

              <h3 className="text-sm font-medium text-stone-700 mb-2">Stato</h3>
              <div className="flex flex-wrap gap-2 mb-8">
                {(Object.keys(STATUS_LABEL) as RequestStatus[]).map((s) => (
                  <button
                    key={s}
                    disabled={busy || selected.status === s}
                    onClick={() => void changeStatus(s)}
                    className={
                      "px-3 py-1.5 rounded-full text-sm border disabled:cursor-default " +
                      (selected.status === s
                        ? "bg-sage-700 text-white border-sage-700"
                        : "bg-white border-stone-300 hover:border-sage-400 disabled:opacity-60")
                    }
                  >
                    {STATUS_LABEL[s]}
                  </button>
                ))}
              </div>

              <div className="border-t border-stone-200 pt-4">
                {!confirmDelete ? (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-2 text-sm text-red-700 hover:text-red-800"
                  >
                    <Trash2 className="w-4 h-4" /> Elimina definitivamente
                  </button>
                ) : (
                  <div className="text-sm">
                    <p className="mb-3">
                      La richiesta di <strong>{fullName(selected)}</strong> verrà cancellata dal database.
                      Non si può annullare.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => void remove()}
                        disabled={busy}
                        className="px-4 py-2 rounded-full bg-red-700 text-white hover:bg-red-800 disabled:opacity-60"
                      >
                        Sì, elimina
                      </button>
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="px-4 py-2 rounded-full border border-stone-300"
                      >
                        Annulla
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </article>
          )}
        </section>
      </div>
    </main>
  );
}
