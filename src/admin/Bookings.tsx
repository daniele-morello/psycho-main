import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, Bell, CalendarPlus, Clock, Loader2, Mail, Phone, RefreshCw, Repeat } from "lucide-react";
import {
  hasMoveRequest,
  isProposedDue,
  type Booking,
  type BookingAction,
  type PaymentSettings,
  type RequestsApi,
  type TransferDetails,
} from "@/admin/api";
import MailBox, { type PendingChange } from "@/admin/MailBox";
import {
  autoReason,
  cancelMail,
  confirmMail,
  declineMail,
  mailErrorOr,
  modeLabel,
  moveDeclinedMail,
  movedMail,
  reasonFor,
  sentNotice,
  shortWhen,
  transferMail,
  when,
  type Message,
} from "@/admin/messages";
import PatientDot from "@/admin/PatientDot";
import Pill from "@/admin/Pill";
import { buildPatients } from "@/admin/patientList";
import Scheduler from "@/admin/Scheduler";
import { checkTransfer, transferDraft, type TransferDraft } from "@/admin/transfer";
import TransferFields from "@/admin/TransferFields";
import { formatEuro } from "@/lib/paymentText";

const HOUR = 3_600_000;

function remaining(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return "scaduta";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `scade tra ${Math.floor(h / 24)} giorni`;
  if (h >= 1) return `scade tra ${h} ${h === 1 ? "ora" : "ore"}`;
  return `scade tra ${Math.max(1, Math.round(ms / 60_000))} minuti`;
}

const ERRORS: Record<string, string> = {
  payment_not_configured:
    "Per chiedere il bonifico mancano prezzo o coordinate: impostali in Impostazioni, «Pagamento e disdetta», oppure usa «Conferma».",
  too_late: "L'appuntamento è già passato.",
  too_late_to_pay:
    "Non c'è più tempo per il bonifico prima della seduta: sposta l'appuntamento più avanti oppure confermalo senza bonifico.",
  wrong_status: "La prenotazione è cambiata nel frattempo. Ho aggiornato l'elenco.",
  forbidden: "Sessione non valida: esci e rientra.",
  slot_taken: "Quell'orario è stato occupato nel frattempo: riapri «Sposta» e scegline un altro.",
  not_found: "La prenotazione non esiste più. Ho aggiornato l'elenco.",
};

type MailKind = "confirm" | "transfer" | "moved" | "moveDeclined" | "decline" | "cancel";
// Cambio ancora da salvare: si applica solo quando si conferma nel riquadro dell'email.
type Change = {
  preview: Booking; // la prenotazione come sarà: serve al testo dell'email
  note: string;
  submit: string;
  done: string; // esito quando si salva senza email
  run: () => Promise<{ code?: string }>;
};
type OpenMail = {
  id: string;
  kind: MailKind;
  change?: Change;
  failed?: { message: Message; error: string }; // cambio salvato, email non partita
};
function messageFor(kind: MailKind, b: Booking, payment: PaymentSettings | null): Message {
  if (kind === "transfer") return transferMail(b, payment);
  if (kind === "moved") return movedMail(b);
  if (kind === "moveDeclined") return moveDeclinedMail(b);
  if (kind === "decline") return declineMail(b);
  if (kind === "cancel") return cancelMail(b);
  return confirmMail(b, payment);
}
// Email con i pulsanti «Modifica» e «Annulla». Il server ricontrolla e li toglie se il
// termine è passato.
const canManage = (kind: MailKind, b: Booking, payment: PaymentSettings | null) =>
  ["confirm", "transfer", "moved", "moveDeclined"].includes(kind) &&
  ["confirmed", "awaiting_payment", "paid"].includes(b.status) &&
  Date.parse(b.starts_at) - (payment?.refund_notice_hours ?? 0) * HOUR > Date.now();
export type BookingFocus = { open: string } | { create: true; at?: number };
type Planner = { kind: "schedule" | "move"; id: string };

// Comandi sugli appuntamenti, dentro la scheda Pazienti. Tre usi:
// - senza single e next: nuovo appuntamento e «Da fare» (ciò che aspetta una decisione)
// - single: i comandi di una seduta, nella scheda del paziente
// - next: il calendario per fissare la seduta successiva a quella indicata
export default function Bookings({
  api,
  onChange,
  heading,
  focus,
  single,
  next,
  reload = 0,
  onPlanner,
  onReady,
}: {
  api: RequestsApi;
  onChange: () => void;
  heading?: ReactNode;
  focus?: BookingFocus; // arrivo dal calendario
  single?: string;
  next?: string;
  reload?: number; // cambia quando gli appuntamenti sono stati modificati altrove
  onPlanner?: (open: boolean) => void; // il calendario ha bisogno di spazio
  onReady?: () => void;
}) {
  const main = !single && !next;
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [payment, setPayment] = useState<PaymentSettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [mail, setMail] = useState<OpenMail | null>(null); // email pronta da inviare
  const [cardNote, setCardNote] = useState<{ id: string; text: string } | null>(null);
  const [askSent, setAskSent] = useState<string | null>(null);
  const [planner, setPlanner] = useState<Planner | null>(next ? { kind: "schedule", id: next } : null);
  const [notice, setNotice] = useState("");
  const [confirmSkip, setConfirmSkip] = useState<{ id: string; series: boolean } | null>(null);
  const [askTransfer, setAskTransfer] = useState<{ id: string; draft: TransferDraft; tried: boolean } | null>(null);
  const [creating, setCreating] = useState(!!focus && "create" in focus);
  const focused = useRef(false);
  const noticeRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [list, pay] = await Promise.all([api.listBookings(), api.getPayment().catch(() => null)]);
      setRows(list);
      setPayment(pay);
      return { list, pay };
    } catch {
      setError("Non è stato possibile caricare le prenotazioni. Riprova o esci e rientra.");
      setRows((r) => r ?? []);
      return { list: [] as Booking[], pay: null };
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  const ready = rows !== null;
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);

  // Appuntamento cliccato nel calendario e ancora da gestire.
  const openId = focus && "open" in focus ? focus.open : null;
  useEffect(() => {
    if (!openId || !rows || focused.current) return;
    focused.current = true;
    document.getElementById(`booking-${openId}`)?.scrollIntoView({ block: "center" });
  }, [openId, rows]);

  useEffect(() => onPlanner?.(!!planner || creating), [planner, creating, onPlanner]);

  // L'esito può essere più in alto del pulsante appena premuto.
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);

  // L'email appena preparata deve essere visibile, anche sul telefono.
  useEffect(() => {
    if (mail) document.getElementById(`mail-${mail.id}`)?.scrollIntoView({ block: "nearest" });
  }, [mail]);

  const act = async (
    action: BookingAction,
    b: Booking,
    transfer?: boolean,
    details?: TransferDetails,
  ): Promise<boolean> => {
    setBusy(b.id);
    setError("");
    setNotice("");
    setCardNote(null);
    const result = await api.manageBooking(action, b.id, transfer, details);
    setBusy(null);
    await load();
    onChange();
    if (result.code) {
      setError(ERRORS[result.code] ?? "L'operazione non è riuscita. Riprova.");
      return false;
    }
    return true;
  };

  if (rows === null) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
      </div>
    );
  }

  const now = Date.now();
  const pending = rows.filter((b) => b.status === "pending" || isProposedDue(b, now));
  const later = rows.filter((b) => b.status === "proposed" && !isProposedDue(b, now));
  const awaiting = rows.filter((b) => b.status === "awaiting_payment");
  const upcoming = rows.filter((b) => (b.status === "confirmed" || b.status === "paid") && Date.parse(b.ends_at) > now);
  const asking = rows.filter((b) => hasMoveRequest(b, now)); // chiedono un altro orario
  const due = [...asking, ...pending, ...awaiting.filter((b) => !asking.includes(b))];

  // Ultima seduta fissata del paziente: da lì si propone la successiva.
  const rootOf = (b: Booking) => b.first_booking_id ?? b.id;
  const lastSession = (b: Booking) =>
    rows
      .filter((x) => rootOf(x) === rootOf(b) && ["proposed", "confirmed", "paid", "awaiting_payment"].includes(x.status))
      .reduce((max, x) => (x.starts_at > max ? x.starts_at : max), b.starts_at);

  const plannerFor = (b: Booking) =>
    planner?.id === b.id && (
      <Scheduler
        api={api}
        booking={b}
        moving={planner.kind === "move" ? b : undefined}
        payment={payment}
        suggestFrom={lastSession(b)}
        onClose={() => setPlanner(null)}
        onDone={async (message, created) => {
          setPlanner(null);
          if (created) return afterCreate(message, created);
          setNotice(message);
          await load();
          onChange();
        }}
        onMove={
          planner.kind === "move" && b.status !== "proposed"
            ? (start, allowOverlap) => prepareMove(b, start, allowOverlap)
            : undefined
        }
      />
    );

  // Uguale per ogni seduta: si conferma subito oppure si chiede prima il
  // bonifico; in questo caso la conferma arriva con «Bonifico ricevuto».
  const confirmButtons = (b: Booking) => (
    <>
      <button
        className={primary}
        disabled={busy === b.id}
        onClick={() => prepareConfirm(b)}
      >
        Conferma
      </button>
      <button
        className={secondary}
        disabled={busy === b.id}
        aria-expanded={askTransfer?.id === b.id}
        onClick={() => {
          setMail(null);
          setAskTransfer({ id: b.id, draft: transferDraft(payment), tried: false });
        }}
      >
        Chiedi il bonifico
      </button>
    </>
  );

  // Coordinate e prezzo, già compilati e modificabili, prima di chiedere il bonifico.
  const transferBox = (b: Booking) => {
    if (askTransfer?.id !== b.id) return null;
    const { errors, details } = checkTransfer(askTransfer.draft);
    return (
      <div className="mt-3 space-y-3">
        <TransferFields
          value={askTransfer.draft}
          reason={autoReason(b)}
          onChange={(draft) => setAskTransfer({ ...askTransfer, draft })}
        />
        {askTransfer.tried && errors.length > 0 && (
          <ul role="alert" className="text-sm text-red-700 space-y-0.5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <button
            className={primary}
            disabled={busy === b.id}
            onClick={() => {
              if (errors.length) setAskTransfer({ ...askTransfer, tried: true });
              else prepareTransfer(b, details);
            }}
          >
            Continua
          </button>
          <button className={secondary} onClick={() => setAskTransfer(null)}>
            Annulla
          </button>
        </div>
      </div>
    );
  };

  const moveButton = (b: Booking, label = "Sposta") => (
    <button
      className={secondary}
      disabled={busy === b.id}
      onClick={() => {
        setNotice("");
        setMail(null);
        setPlanner({ kind: "move", id: b.id });
      }}
    >
      {label}
    </button>
  );

  // Ogni cambio che avvisa il paziente passa dal riquadro dell'email e si salva
  // solo da lì: chiudendolo la prenotazione resta com'era.
  const prepare = (b: Booking, kind: MailKind, change: Change) => {
    setError("");
    setNotice("");
    setCardNote(null);
    setAskSent(null);
    setAskTransfer(null);
    setPlanner(null);
    setMail({ id: b.id, kind, change });
  };
  const prepareConfirm = (b: Booking) =>
    prepare(b, "confirm", {
      preview: { ...b, status: "confirmed", price_cents: null, payment_deadline: null },
      note:
        b.status === "awaiting_payment"
          ? `L'appuntamento diventa confermato senza aspettare il bonifico.${b.link_sent_at ? " Hai già inviato le coordinate: avvisa la persona che il bonifico non serve più." : ""}`
          : "L'appuntamento diventa confermato.",
      submit: "Conferma",
      done: "Appuntamento confermato, senza inviare email.",
      run: () => api.manageBooking("confirm", b.id, false),
    });
  const preparePaid = (b: Booking) =>
    prepare(b, "confirm", {
      preview: { ...b, status: "paid" },
      note: `Hai ricevuto il bonifico${b.price_cents ? ` di ${formatEuro(b.price_cents)}` : ""} con causale «${reasonFor(b)}»? L'appuntamento diventa confermato e pagato.`,
      submit: "Conferma",
      done: "Appuntamento confermato e pagato, senza inviare email.",
      run: () => api.manageBooking("mark_paid", b.id),
    });
  const prepareTransfer = (b: Booking, details: TransferDetails) => {
    if (!payment) return setError("Non riesco a leggere i dati di «Pagamento e disdetta». Aggiorna l'elenco e riprova.");
    // Stesso calcolo di manage-booking; al salvataggio vale la scadenza del server.
    const deadline = Math.min(
      Date.now() + payment.payment_window_hours * HOUR,
      Date.parse(b.starts_at) - payment.payment_cutoff_hours * HOUR,
    );
    if (deadline <= Date.now()) return setError(ERRORS.too_late_to_pay);
    prepare(b, "transfer", {
      preview: {
        ...b,
        status: "awaiting_payment",
        price_cents: details.price_cents,
        bank_holder: details.holder,
        bank_iban: details.iban,
        bank_reason: details.reason,
        payment_deadline: new Date(deadline).toISOString(),
      },
      note: "L'appuntamento va in «In attesa di bonifico».",
      submit: "Accetta",
      done: "Appuntamento in attesa di bonifico: le coordinate non sono state inviate.",
      run: () => api.manageBooking("confirm", b.id, true, details),
    });
  };
  const prepareMove = (b: Booking, start: string, allowOverlap: boolean) => {
    const cutoff = Date.parse(start) - (payment?.payment_cutoff_hours ?? 24) * HOUR;
    prepare(b, "moved", {
      preview: {
        ...b,
        starts_at: start,
        payment_deadline: b.payment_deadline && new Date(Math.min(Date.parse(b.payment_deadline), cutoff)).toISOString(),
      },
      note: `L'appuntamento passa da ${when(b.starts_at)} a ${when(start)}. Il vecchio orario torna libero.`,
      submit: "Sposta",
      done: "Appuntamento spostato, senza inviare email.",
      run: () => api.move(b.id, start, allowOverlap),
    });
  };
  // Orario chiesto dal paziente: se accettato è un normale spostamento.
  const prepareMoveDeclined = (b: Booking, requested: string) =>
    prepare(b, "moveDeclined", {
      preview: b,
      note: `L'appuntamento resta a ${when(b.starts_at)}.`,
      submit: "Rifiuta il cambio",
      done: "Cambio di orario rifiutato, senza inviare email. L'appuntamento resta com'era.",
      run: () => api.declineMove(b.id, requested),
    });
  const prepareDecline = (b: Booking) =>
    prepare(b, "decline", {
      preview: b,
      note: "La richiesta viene rifiutata e l'orario torna libero.",
      submit: "Rifiuta",
      done: "Richiesta rifiutata, senza inviare email.",
      run: () => api.manageBooking("decline", b.id),
    });
  const prepareCancel = (b: Booking) =>
    prepare(b, "cancel", {
      preview: b,
      note: `L'appuntamento viene annullato e l'orario torna libero.${b.status === "paid" ? " L'eventuale rimborso va fatto con un bonifico." : ""}`,
      submit: "Annulla l'appuntamento",
      done: "Appuntamento annullato, senza inviare email.",
      run: () => api.manageBooking("cancel", b.id),
    });

  const seriesLabel = (b: Booking) => {
    if (!b.series_id) return null;
    const series = rows.filter((x) => x.series_id === b.series_id).sort((x, y) => x.starts_at.localeCompare(y.starts_at));
    return `serie ${series.findIndex((x) => x.id === b.id) + 1} di ${series.length}`;
  };

  // Altre prenotazioni attive nello stesso orario (scelte dopo l'avviso).
  const ACTIVE = ["pending", "proposed", "awaiting_payment", "confirmed", "paid"];
  const sharing = (b: Booking) =>
    ACTIVE.includes(b.status) && Date.parse(b.ends_at) > now
      ? rows.filter(
          (x) =>
            x.id !== b.id &&
            ACTIVE.includes(x.status) &&
            Date.parse(x.starts_at) < Date.parse(b.ends_at) &&
            Date.parse(b.starts_at) < Date.parse(x.ends_at),
        )
      : [];

  const refresh = async () => {
    await load();
    onChange();
  };
  // Esito: accanto alla seduta se resta dov'è, altrimenti in cima con il nome.
  const tell = (b: Booking, kind: MailKind, text: string) => {
    const stays = single ? b.id === single && kind !== "cancel" : kind === "transfer" || (kind === "moved" && !asking.includes(b));
    if (stays) setCardNote({ id: b.id, text });
    else setNotice(`${b.name} ${b.surname}: ${text}`);
  };
  const mailSent = async (b: Booking, open: OpenMail, text: string, sent: boolean) => {
    const { kind } = open;
    setMail(null);
    if (kind === "transfer" && sent) await act("link_sent", b);
    else if (open.change) await refresh();
    if (kind === "transfer" && !sent) setAskSent(b.id);
    tell(b, kind, text);
  };
  const pendingChange = (b: Booking, open: OpenMail): PendingChange | undefined => {
    const { change } = open;
    if (!change) return undefined;
    return {
      note: change.note,
      submit: change.submit,
      back: open.kind === "cancel" ? "Torna indietro" : "Annulla",
      apply: async (text) => {
        const { code } = await change.run().catch(() => ({ code: "error" }));
        if (code === "wrong_status" || code === "not_found") {
          setMail(null);
          setError(ERRORS[code]);
          await refresh();
          if (main) window.scrollTo(0, 0); // l'errore è in cima
        }
        if (code) return { error: ERRORS[code] ?? "L'operazione non è riuscita. Riprova." };
        // La scadenza del bonifico parte da adesso, non da quando si è aperta l'email.
        const shown = change.preview.payment_deadline;
        if (!shown) return { text };
        const saved = (await api.listBookings().catch(() => [])).find((x) => x.id === b.id)?.payment_deadline;
        return { text: saved ? text.replace(shortWhen(shown), shortWhen(saved)) : text };
      },
      onFailed: async (message, error) => {
        await refresh();
        setMail({ id: b.id, kind: open.kind, failed: { message, error: `Il cambio è salvato, ma l'email no. ${error}` } });
      },
      onSkipped: async () => {
        setMail(null);
        await refresh();
        tell(b, open.kind, change.done);
      },
    };
  };
  const mailBox = (b: Booking, open: OpenMail) => (
    <div id={`mail-${b.id}`}>
      <MailBox
        key={`${b.id}-${open.kind}-${open.change ? "change" : open.failed ? "failed" : "mail"}`}
        api={api}
        target={{ booking_id: b.id, manage: canManage(open.kind, open.change?.preview ?? b, payment) }}
        to={b.email}
        who={`${b.name} ${b.surname}`}
        message={open.failed?.message ?? messageFor(open.kind, open.change?.preview ?? b, payment)}
        failure={open.failed?.error}
        pending={pendingChange(b, open)}
        onClose={() => setMail(null)}
        onSent={(text, sent) => void mailSent(b, open, text, sent)}
      />
    </div>
  );
  const openMail = (b: Booking, kind: MailKind) => {
    setNotice("");
    setCardNote(null);
    setPlanner(null);
    setMail({ id: b.id, kind });
  };
  // Email di un appuntamento che qui non si vede (più): sta in cima.
  const shown = (x: Booking) =>
    (single ? x.id === single : main && due.includes(x)) && x.status !== "declined" && x.status !== "cancelled";
  const detached = mail && rows.find((x) => x.id === mail.id && !shown(x));

  // Nuovo appuntamento: se c'è l'email, la conferma o le coordinate partono da sole.
  const afterCreate = async (message: string, created?: { id: string; mail: boolean }) => {
    setCreating(false);
    setNotice(message);
    if (main) window.scrollTo(0, 0); // l'esito è in cima
    const { list, pay } = await load();
    onChange();
    const b = created && list.find((x) => x.id === created.id);
    if (!b || !created.mail || !b.email) return;
    setNotice(`${message} Invio l'email a ${b.email}…`);
    const kind: MailKind = b.status === "awaiting_payment" ? "transfer" : "confirm";
    const { code, saved } = await api
      .sendMail({ booking_id: b.id, manage: canManage(kind, b, pay) }, messageFor(kind, b, pay))
      .catch(() => ({ code: "mail_uncertain", saved: false }));
    if (code) {
      setNotice(message);
      setError(mailErrorOr(code));
      setMail({ id: b.id, kind });
      return;
    }
    if (kind === "transfer") await act("link_sent", b);
    setNotice(`${message} ${sentNotice(b.email, !!saved)}`);
  };

  const card = (b: Booking) => (
    <li
      key={b.id}
      id={`booking-${b.id}`}
      className={"bg-white rounded-xl border p-4 " + (b.id === openId ? "border-sage-500 ring-2 ring-sage-100 animate-spot" : "border-stone-200")}
    >
      <p className="font-medium flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>
          <PatientDot name={`${b.name} ${b.surname}`} />
          {b.name} {b.surname}
        </span>
        <Pill tone="yellow">{asking.includes(b) ? "Chiede un altro orario" : b.status === "awaiting_payment" ? "In attesa di bonifico" : "Da confermare"}</Pill>
      </p>
      <p className="text-sm text-stone-700 mb-2">
        <span className="inline-block first-letter:uppercase">{when(b.starts_at)}</span> · {modeLabel(b)}
        {b.price_cents ? ` · ${formatEuro(b.price_cents)}` : ""}
        {b.payment_waived ? " · gratuita" : ""}
        {b.first_booking_id ? (
          <span className="ml-2 inline-flex items-center gap-1 text-xs text-sage-700">
            {b.series_id && <Repeat className="w-3 h-3" />}
            {b.series_id ? seriesLabel(b) : "seduta successiva"}
          </span>
        ) : (
          <span className="ml-2 text-xs text-stone-500">primo colloquio</span>
        )}
      </p>
      <div className="flex flex-wrap gap-3 text-xs text-stone-500 mb-3">
        <span className="inline-flex items-center gap-1">
          <Mail className="w-3.5 h-3.5 shrink-0" /> {b.email ?? "nessuna email"}
        </span>
        {b.phone && (
          <a href={`tel:${b.phone}`} className="inline-flex items-center gap-1 hover:text-stone-800">
            <Phone className="w-3.5 h-3.5" /> {b.phone}
          </a>
        )}
      </div>
      {cardBody(b)}
    </li>
  );
  const cardBody = (b: Booking) => (
    <>
      {sharing(b).length > 0 && (
        <p className="text-xs text-clay-800 mb-3 flex items-center gap-1">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Stesso orario di{" "}
          {sharing(b).map((x) => `${x.name} ${x.surname}`).join(", ")}
        </p>
      )}
      {moveRequest(b)}
      {actionsFor(b)}
      {(b.status === "pending" || b.status === "proposed") && transferBox(b)}
      {mail?.id === b.id && !detached && mailBox(b, mail)}
      {cardNote?.id === b.id && (
        <p role="status" className="mt-3 text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-3 py-2">
          {cardNote.text}
        </p>
      )}
      {plannerFor(b)}
    </>
  );

  const button = "px-3 py-1.5 rounded-full text-sm border disabled:opacity-60";
  const primary = button + " bg-sage-700 border-sage-700 text-white hover:bg-sage-800";
  const secondary = button + " bg-white border-stone-300 hover:border-sage-400";
  const danger = button + " bg-red-700 border-red-700 text-white hover:bg-red-800";

  const promptBox = (text: string, yes: () => void) => (
    <div className="mt-3 rounded-lg border border-sage-200 bg-sage-50 px-3 py-2 text-sm">
      <p className="mb-2">{text}</p>
      <div className="flex gap-2">
        <button className={primary} onClick={yes}>
          Sì
        </button>
        <button className={secondary} onClick={() => setAskSent(null)}>
          Non ancora
        </button>
      </div>
    </div>
  );

  const errorBox = error && (
    <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
      {error}
    </p>
  );
  const noticeBox = notice && (
    <div ref={noticeRef} role="status" className="text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-4 py-3">
      {notice}
    </div>
  );

  if (!main) {
    const b = rows.find((x) => x.id === (single ?? next));
    return (
      <div className="space-y-3">
        {errorBox}
        {noticeBox}
        {mail && detached && mailBox(detached, mail)}
        {b && (single ? <div>{cardBody(b)}</div> : plannerFor(b))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">{heading}</div>
        <div className="flex items-center gap-2">
          <button
            className={primary + " inline-flex items-center gap-1"}
            onClick={() => {
              setNotice("");
              setPlanner(null);
              setCreating(true);
            }}
          >
            <CalendarPlus className="w-4 h-4" /> Nuovo appuntamento
          </button>
          <button
            onClick={() => void refresh()}
            className="p-2 text-stone-500 hover:text-stone-800"
            aria-label="Aggiorna"
            title="Aggiorna"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {creating && (
        <Scheduler
          api={api}
          patients={buildPatients(rows, now)}
          payment={payment}
          startAt={focus && "create" in focus ? focus.at : undefined}
          onClose={() => setCreating(false)}
          onDone={(message, created) => void afterCreate(message, created)}
        />
      )}

      {errorBox}
      {noticeBox}

      {mail && detached && mailBox(detached, mail)}

      {due.length > 0 && (
        <section className="rounded-2xl bg-stone-200/60 p-3 sm:p-5">
          <h2 className="text-lg font-semibold mb-3 flex items-center gap-2.5">
            <Bell className="w-5 h-5 shrink-0" strokeWidth={1.75} aria-hidden="true" /> Da fare <Pill tone="yellow">{due.length}</Pill>
          </h2>
          <ul className="space-y-3">{due.map(card)}</ul>
        </section>
      )}
    </div>
  );

  // Comandi adatti allo stato della seduta, uguali in «Da fare» e nella scheda del paziente.
  function actionsFor(b: Booking): ReactNode {
    if (pending.includes(b)) return b.status === "proposed" ? proposedDueActions(b) : pendingActions(b);
    if (later.includes(b)) return proposedActions(b, false);
    if (awaiting.includes(b)) return awaitingActions(b);
    if (main && asking.includes(b)) return null; // in «Da fare» basta la decisione sull'orario
    if (upcoming.includes(b)) return upcomingActions(b);
    return null; // svolta o chiusa: si può solo eliminare, dall'elenco delle sedute
  }
  // Il paziente ha chiesto un altro orario: finché non si decide vale quello attuale.
  function moveRequest(b: Booking) {
    const to = b.move_requested_to;
    if (!to || !asking.includes(b)) return null;
    const start = Date.parse(to);
    const end = start + Date.parse(b.ends_at) - Date.parse(b.starts_at);
    const passed = start <= now;
    const busyWith = (rows ?? []).filter(
      (x) => x.id !== b.id && ACTIVE.includes(x.status) && Date.parse(x.starts_at) < end && start < Date.parse(x.ends_at),
    );
    return (
      <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm">
        <p>
          Chiede di spostare l'appuntamento a <strong className="font-medium">{when(to)}</strong>.
        </p>
        <p className="text-xs text-stone-600 mt-1">
          {passed
            ? "L'orario chiesto è già passato: proponi un altro orario o rifiuta."
            : `Finché non accetti resta valido ${when(b.starts_at)}.`}
        </p>
        {!passed && busyWith.length > 0 && (
          <p className="text-xs text-clay-800 mt-1 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Nel frattempo quell'orario è stato occupato da{" "}
            {busyWith.map((x) => `${x.name} ${x.surname}`).join(", ")}. Se accetti, i due appuntamenti si sovrappongono.
          </p>
        )}
        <div className="flex flex-wrap gap-2 mt-3">
          {!passed && (
            <button className={primary} disabled={busy === b.id} onClick={() => prepareMove(b, to, busyWith.length > 0)}>
              Accetta il nuovo orario
            </button>
          )}
          <button className={secondary} disabled={busy === b.id} onClick={() => prepareMoveDeclined(b, to)}>
            Rifiuta
          </button>
          {main && b.status !== "awaiting_payment" && moveButton(b, "Scegli un altro orario")}
        </div>
      </div>
    );
  }
  function proposedDueActions(b: Booking) {
    return (
      <>
        <p className="text-xs text-clay-800 inline-flex items-center gap-1 mb-3">
          <Clock className="w-3.5 h-3.5" /> Seduta proposta: confermala, spostala o saltala. Se non la confermi
          prima dell'inizio si annulla da sola.
        </p>
        {proposedActions(b, true)}
      </>
    );
  }
  function pendingActions(b: Booking) {
    return (
      <>
        <p className="text-xs text-clay-800 inline-flex items-center gap-1 mb-3">
          <Clock className="w-3.5 h-3.5" /> Da confermare entro {shortWhen(b.confirm_deadline ?? b.starts_at)} (
          {remaining(b.confirm_deadline ?? b.starts_at)}). Poi si annulla da sola.
        </p>
        <div className="flex flex-wrap gap-2">
          {confirmButtons(b)}
          {moveButton(b)}
          <button className={secondary} disabled={busy === b.id} onClick={() => prepareDecline(b)}>
            Rifiuta
          </button>
        </div>
      </>
    );
  }
  function awaitingActions(b: Booking) {
    return (
      <>
        <p className="text-xs text-clay-800 inline-flex items-center gap-1 mb-2">
          <Clock className="w-3.5 h-3.5" /> Bonifico entro{" "}
          {b.payment_deadline ? shortWhen(b.payment_deadline) : "—"} (
          {b.payment_deadline ? remaining(b.payment_deadline) : ""}). Se non arriva in tempo, l'orario torna libero.
        </p>
        <p className={"text-xs mb-1 " + (b.link_sent_at ? "text-sage-700" : "text-red-700 font-medium")}>
          {b.link_sent_at
            ? `Coordinate inviate il ${shortWhen(b.link_sent_at)}.`
            : "Coordinate per il bonifico non ancora inviate."}
        </p>
        <p className="text-xs text-stone-500 mb-3">
          Causale da cercare nell'estratto conto: «{reasonFor(b)}».
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy === b.id} onClick={() => preparePaid(b)}>
            Bonifico ricevuto
          </button>
          <button className={secondary} disabled={busy === b.id} onClick={() => openMail(b, "transfer")}>
            {b.link_sent_at ? "Reinvia le coordinate" : "Invia le coordinate per il bonifico"}
          </button>
          {moveButton(b)}
          <button className={secondary} disabled={busy === b.id} onClick={() => prepareConfirm(b)}>
            Conferma senza bonifico
          </button>
          <button className={secondary} disabled={busy === b.id} onClick={() => prepareCancel(b)}>
            Annulla appuntamento
          </button>
        </div>
        {askSent === b.id &&
          promptBox("Hai inviato le coordinate per il bonifico?", async () => {
            setAskSent(null);
            await act("link_sent", b);
          })}
      </>
    );
  }
  function upcomingActions(b: Booking) {
    return (
      <>
        <p className="text-xs text-sage-700 mb-3">
          {b.status === "paid" ? "Confermato e pagato." : "Confermato."}
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} disabled={busy === b.id} onClick={() => openMail(b, "confirm")}>
            Scrivi la conferma
          </button>
          {moveButton(b)}
          <button className={secondary} disabled={busy === b.id} onClick={() => prepareCancel(b)}>
            Annulla appuntamento
          </button>
        </div>
      </>
    );
  }
  function proposedActions(b: Booking, due: boolean) {
    return (
      <>
        <div className="flex flex-wrap gap-2">
          {due && confirmButtons(b)}
          {moveButton(b)}
          <button className={secondary} disabled={busy === b.id} onClick={() => setConfirmSkip({ id: b.id, series: false })}>
            Salta questa seduta
          </button>
          {b.series_id && (
            <button className={secondary} disabled={busy === b.id} onClick={() => setConfirmSkip({ id: b.id, series: true })}>
              Interrompi la serie
            </button>
          )}
        </div>
        {confirmSkip?.id === b.id && (
          <div className="mt-3 flex flex-wrap gap-2 items-center text-sm">
            <span>
              {confirmSkip.series
                ? "Annullare questa seduta e tutte le successive della serie? Gli orari tornano liberi."
                : "Saltare questa seduta? L'orario torna libero."}
            </span>
            <button
              className={danger}
              disabled={busy === b.id}
              onClick={async () => {
                const series = confirmSkip.series;
                setConfirmSkip(null);
                if (await act(series ? "cancel_series" : "cancel", b)) {
                  setNotice(series ? "Serie interrotta." : "Seduta saltata.");
                }
              }}
            >
              Sì
            </button>
            <button className={secondary} onClick={() => setConfirmSkip(null)}>
              No
            </button>
          </div>
        )}
      </>
    );
  }
}

// Elimina una sola seduta (svolta, annullata, rifiutata o scaduta).
export function DeleteSession({ b, busy, onDelete }: { b: Booking; busy: boolean; onDelete: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {ask ? (
        <>
          <span>
            Eliminare definitivamente?{b.first_booking_id ? "" : " Si eliminano anche tutte le sedute successive collegate e le note del paziente."} Non si
            può annullare.
          </span>
          <button className="px-3 py-1.5 rounded-full text-sm bg-red-700 text-white disabled:opacity-60" disabled={busy} onClick={onDelete}>
            Sì, elimina
          </button>
          <button className="px-3 py-1.5 rounded-full text-sm border border-stone-300" onClick={() => setAsk(false)}>
            No
          </button>
        </>
      ) : (
        <button className="text-xs text-red-700 hover:text-red-800 underline underline-offset-2" disabled={busy} onClick={() => setAsk(true)}>
          Elimina
        </button>
      )}
    </div>
  );
}
