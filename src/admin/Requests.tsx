import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Loader2, Phone, Reply, Trash2 } from "lucide-react";
import type { ContactRequest, MailFolder, MailSummary, RequestStatus, RequestsApi } from "@/admin/api";
import { fullName, STATUS_BADGE, STATUS_LABEL } from "@/admin/inbox";
import MailBox from "@/admin/MailBox";
import { requestMail } from "@/admin/messages";

// Richieste dal sito, dentro la scheda Messaggi.

const dateFormat = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

type Run = (action: () => Promise<unknown>, failure: string) => Promise<void>;

export function ExpiredRequests({ count, busy, onPurge }: { count: number; busy: boolean; onPurge: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="rounded-xl border border-clay-300 bg-clay-50 px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
      <p>
        <strong>{count}</strong> {count === 1 ? "richiesta dal sito ha superato" : "richieste dal sito hanno superato"} i tempi di
        conservazione (chiuse da più di 6 mesi, o ricevute da più di 12 mesi).
      </p>
      {!ask ? (
        <button onClick={() => setAsk(true)} className="shrink-0 px-4 py-2 rounded-full bg-clay-600 text-white hover:bg-clay-700">
          Elimina ora
        </button>
      ) : (
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => {
              setAsk(false);
              onPurge();
            }}
            disabled={busy}
            className="px-4 py-2 rounded-full bg-red-700 text-white hover:bg-red-800 disabled:opacity-60"
          >
            Sì, elimina {count}
          </button>
          <button onClick={() => setAsk(false)} className="px-4 py-2 rounded-full border border-stone-300 bg-white">
            Annulla
          </button>
        </div>
      )}
    </div>
  );
}

export function RequestDetail({
  api,
  request: r,
  busy,
  run,
  draft,
  onDraft,
  refresh,
  onBack,
  onOpenMail,
}: {
  api: RequestsApi;
  request: ContactRequest;
  busy: boolean;
  run: Run;
  draft: string | undefined; // risposta non ancora inviata
  onDraft: (text: string | null) => void;
  refresh: number; // cambia quando la posta è stata modificata
  onBack: () => void;
  onOpenMail: (folder: MailFolder, m: MailSummary) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sent, setSent] = useState({ n: 0, text: "" });

  const replySent = async (text: string) => {
    onDraft(null);
    setSent((s) => ({ n: s.n + 1, text }));
    if (r.status === "new") {
      await run(
        () => api.setStatus(r.id, "contacted"),
        "La risposta è stata inviata, ma lo stato non è stato aggiornato: segnala tu come Ricontattata.",
      );
    }
  };

  return (
    <article className="bg-white rounded-xl border border-stone-200 p-4 sm:p-6">
      <button onClick={onBack} className="md:hidden flex items-center gap-1 text-sm text-stone-500 mb-4">
        <ArrowLeft className="w-4 h-4" /> Elenco
      </button>
      <div className="flex items-start justify-between gap-3 mb-1">
        <h2 className="text-lg font-medium break-words min-w-0">{fullName(r)}</h2>
        <span className={"text-xs rounded-full px-2.5 py-0.5 shrink-0 " + STATUS_BADGE[r.status]}>{STATUS_LABEL[r.status]}</span>
      </div>
      <p className="text-sm text-stone-500 mb-4">Richiesta dal sito, ricevuta il {formatDate(r.created_at)}</p>

      <div className="flex flex-wrap gap-2 mb-5">
        <button
          onClick={() => {
            setSent((s) => ({ ...s, text: "" }));
            if (draft === undefined) onDraft(requestMail(r.name).text);
          }}
          aria-expanded={draft !== undefined}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-stone-300 text-sm text-left break-all hover:border-sage-400"
        >
          <Reply className="w-4 h-4 shrink-0" /> Rispondi a {r.email}
        </button>
        {r.phone && (
          <a
            href={`tel:${r.phone}`}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-stone-300 text-sm hover:border-sage-400"
          >
            <Phone className="w-4 h-4" /> {r.phone}
          </a>
        )}
      </div>

      {sent.text && (
        <p role="status" className="mb-5 text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-4 py-3">
          {sent.text}
        </p>
      )}

      {draft !== undefined && (
        <div className="mb-5">
          <MailBox
            api={api}
            target={{ id: r.id }}
            to={r.email}
            who={fullName(r)}
            message={{ ...requestMail(r.name), text: draft }}
            onText={onDraft}
            onClose={() => onDraft(null)}
            onSent={(text) => void replySent(text)}
          />
        </div>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm mb-5">
        <dt className="text-stone-500">Servizio</dt>
        <dd>{r.service ?? "—"}</dd>
        <dt className="text-stone-500">Modalità</dt>
        <dd>{r.consultation_mode ?? "—"}</dd>
        {/* Campo tolto dal modulo il 14/12/2026: resta solo nelle richieste precedenti. */}
        {r.preferred_time && (
          <>
            <dt className="text-stone-500">Orario preferito</dt>
            <dd>{r.preferred_time}</dd>
          </>
        )}
      </dl>

      <h3 className="text-sm font-medium text-stone-700 mb-2">Messaggio</h3>
      {r.message ? (
        <p className="text-sm whitespace-pre-wrap break-words bg-stone-50 rounded-lg px-4 py-3 mb-5">{r.message}</p>
      ) : (
        <p className="text-sm text-stone-400 italic mb-5">Nessun messaggio.</p>
      )}

      <Exchanged api={api} email={r.email} refresh={refresh + sent.n} onOpen={onOpenMail} />

      <h3 className="text-sm font-medium text-stone-700 mb-2">Stato</h3>
      <div className="flex flex-wrap gap-2 mb-6">
        {(Object.keys(STATUS_LABEL) as RequestStatus[]).map((s) => (
          <button
            key={s}
            disabled={busy || r.status === s}
            onClick={() => void run(() => api.setStatus(r.id, s), "Lo stato non è stato aggiornato.")}
            className={
              "px-3 py-1.5 rounded-full text-sm border disabled:cursor-default " +
              (r.status === s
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
          <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-2 text-sm text-red-700 hover:text-red-800">
            <Trash2 className="w-4 h-4" /> Elimina la richiesta
          </button>
        ) : (
          <div className="text-sm">
            <p className="mb-3">
              La richiesta di <strong>{fullName(r)}</strong> verrà cancellata dal database. Non si può annullare. Le email scambiate
              restano nella casella.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => void run(() => api.remove(r.id), "La richiesta non è stata eliminata.")}
                disabled={busy}
                className="px-4 py-2 rounded-full bg-red-700 text-white hover:bg-red-800 disabled:opacity-60"
              >
                Sì, elimina
              </button>
              <button onClick={() => setConfirmDelete(false)} className="px-4 py-2 rounded-full border border-stone-300">
                Annulla
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

// Email ricevute e inviate a questa persona: cercate al momento nella casella, mai salvate.
function Exchanged({
  api,
  email,
  refresh,
  onOpen,
}: {
  api: RequestsApi;
  email: string;
  refresh: number;
  onOpen: (folder: MailFolder, m: MailSummary) => void;
}) {
  const [list, setList] = useState<{ folder: MailFolder; m: MailSummary }[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    const same = (a: { address: string } | null) => a?.address.toLowerCase() === email.toLowerCase();
    Promise.all([api.mailList("inbox", 0, email), api.mailList("sent", 0, email)]).then(
      ([inbox, sent]) =>
        alive &&
        setList(
          [
            ...inbox.messages.filter((m) => same(m.from)).map((m) => ({ folder: "inbox" as const, m })),
            ...sent.messages.filter((m) => m.to.some(same)).map((m) => ({ folder: "sent" as const, m })),
          ].sort((a, b) => b.m.date.localeCompare(a.m.date)),
        ),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [api, email, refresh]);

  return (
    <section className="mb-5">
      <h3 className="text-sm font-medium text-stone-700 mb-2">Email scambiate</h3>
      {failed ? (
        <p className="text-sm text-stone-500">La posta non risponde in questo momento: riprova tra poco.</p>
      ) : !list ? (
        <Loader2 className="w-5 h-5 animate-spin text-sage-600" aria-label="Cerco nella posta" />
      ) : list.length === 0 ? (
        <p className="text-sm text-stone-500">Ancora nessuna, né ricevuta né inviata.</p>
      ) : (
        <ul className="divide-y divide-stone-100 border-y border-stone-100">
          {list.map(({ folder, m }) => (
            <li key={`${folder}-${m.uid}`}>
              <button onClick={() => onOpen(folder, m)} className="w-full text-left text-sm py-2 flex items-center gap-2 hover:bg-stone-50">
                {folder === "sent" ? (
                  <ArrowUpRight className="w-4 h-4 shrink-0 text-stone-500" aria-label="Inviata" />
                ) : (
                  <ArrowDownLeft className="w-4 h-4 shrink-0 text-sage-700" aria-label="Ricevuta" />
                )}
                <span className={"grow min-w-0 truncate " + (m.seen ? "" : "font-semibold")}>{m.subject || "(senza oggetto)"}</span>
                <span className="text-xs text-stone-500 whitespace-nowrap">{formatDate(m.date)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
