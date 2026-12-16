import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, CalendarPlus, Clock, Loader2, Mail, Phone, RefreshCw, Repeat } from "lucide-react";
import {
  isProposedDue,
  type Booking,
  type BookingAction,
  type PaymentSettings,
  type RequestsApi,
  type TransferDetails,
} from "@/admin/api";
import MailBox from "@/admin/MailBox";
import {
  cancelMail,
  confirmMail,
  declineMail,
  mailErrorOr,
  modeLabel,
  movedMail,
  reasonFor,
  shortWhen,
  transferMail,
  when,
  type Message,
} from "@/admin/messages";
import { buildPatients } from "@/admin/patientList";
import Scheduler from "@/admin/Scheduler";
import { checkTransfer, transferDraft, type TransferDraft } from "@/admin/transfer";
import TransferFields from "@/admin/TransferFields";
import { formatEuro } from "@/lib/paymentText";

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
    "Per chiedere il bonifico mancano prezzo o coordinate: impostali nel tab «Pagamento e disdetta», oppure usa «Conferma».",
  too_late: "L'appuntamento è già passato.",
  too_late_to_pay:
    "Non c'è più tempo per il bonifico prima della seduta: sposta l'appuntamento più avanti oppure confermalo senza bonifico.",
  wrong_status: "La prenotazione è cambiata nel frattempo. Ho aggiornato l'elenco.",
  forbidden: "Sessione non valida: esci e rientra.",
};

type MailKind = "confirm" | "transfer" | "moved" | "decline" | "cancel";
type OpenMail = { id: string; kind: MailKind };
function messageFor(kind: MailKind, b: Booking, payment: PaymentSettings | null): Message {
  if (kind === "transfer") return transferMail(b, payment);
  if (kind === "moved") return movedMail(b);
  if (kind === "decline") return declineMail(b);
  if (kind === "cancel") return cancelMail(b);
  return confirmMail(b, payment);
}
export type BookingFocus = { open: string } | { create: true; at?: number };
type Planner = { kind: "schedule" | "move"; id: string };

export default function Bookings({
  api,
  onChange,
  focus,
}: {
  api: RequestsApi;
  onChange: () => void;
  focus?: BookingFocus; // arrivo dal calendario
}) {
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [payment, setPayment] = useState<PaymentSettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDecline, setConfirmDecline] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [mail, setMail] = useState<OpenMail | null>(null); // email pronta da inviare
  const [cardNote, setCardNote] = useState<{ id: string; text: string } | null>(null);
  const [askSent, setAskSent] = useState<string | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const [planner, setPlanner] = useState<Planner | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmSkip, setConfirmSkip] = useState<{ id: string; series: boolean } | null>(null);
  const [askTransfer, setAskTransfer] = useState<{ id: string; draft: TransferDraft; tried: boolean } | null>(null);
  const [confirmNoTransfer, setConfirmNoTransfer] = useState<string | null>(null);
  const [confirmPaid, setConfirmPaid] = useState<string | null>(null);
  const [creating, setCreating] = useState(!!focus && "create" in focus);
  const focused = useRef(false);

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
  }, [load]);

  // Appuntamento cliccato nel calendario: lo si mostra, aprendo se serve la
  // sezione in cui si trova.
  const openId = focus && "open" in focus ? focus.open : null;
  useEffect(() => {
    if (!openId || !rows || focused.current) return;
    const card = document.getElementById(`booking-${openId}`);
    if (card) {
      focused.current = true;
      card.scrollIntoView({ block: "center" });
    } else {
      setShowLater(true);
      setShowArchive(true);
    }
  }, [openId, rows, showLater, showArchive]);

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
  const archive = rows
    .filter((b) => !pending.includes(b) && !later.includes(b) && !awaiting.includes(b) && !upcoming.includes(b))
    .reverse();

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
        suggestFrom={lastSession(b)}
        onClose={() => setPlanner(null)}
        onDone={async (message) => {
          const moved = planner.kind === "move" && b.status !== "proposed";
          setPlanner(null);
          setNotice(message);
          await load();
          onChange();
          if (moved) setMail({ id: b.id, kind: "moved" });
        }}
      />
    );

  // Uguale per ogni seduta: si conferma subito oppure si chiede prima il
  // bonifico; in questo caso la conferma arriva con «Bonifico ricevuto».
  const confirmButtons = (b: Booking) => (
    <>
      <button
        className={primary}
        disabled={busy === b.id}
        onClick={async () => {
          if (await act("confirm", b, false)) setMail({ id: b.id, kind: "confirm" });
        }}
      >
        Conferma
      </button>
      <button
        className={secondary}
        disabled={busy === b.id}
        aria-expanded={askTransfer?.id === b.id}
        onClick={() => setAskTransfer({ id: b.id, draft: transferDraft(payment), tried: false })}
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
          reason={reasonFor(b)}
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
            onClick={async () => {
              if (errors.length) return setAskTransfer({ ...askTransfer, tried: true });
              if (await act("confirm", b, true, details)) {
                setAskTransfer(null);
                setMail({ id: b.id, kind: "transfer" });
              }
            }}
          >
            Accetta e chiedi il bonifico
          </button>
          <button className={secondary} onClick={() => setAskTransfer(null)}>
            Annulla
          </button>
        </div>
      </div>
    );
  };

  const moveButton = (b: Booking) => (
    <button
      className={secondary}
      disabled={busy === b.id}
      onClick={() => {
        setNotice("");
        setPlanner({ kind: "move", id: b.id });
      }}
    >
      Sposta
    </button>
  );

  const noTransferBox = (b: Booking) => (
    <div className="mt-3 rounded-lg border border-clay-200 bg-clay-50 px-3 py-2 text-sm">
      <p className="mb-2">
        Confermare l'appuntamento <strong>senza aspettare il bonifico</strong>?
        {b.link_sent_at ? " Hai già inviato le coordinate: avvisa la persona che il bonifico non serve più." : ""}
      </p>
      <div className="flex gap-2">
        <button
          className={primary}
          disabled={busy === b.id}
          onClick={async () => {
            setConfirmNoTransfer(null);
            if (await act("confirm", b, false)) setMail({ id: b.id, kind: "confirm" });
          }}
        >
          Sì, conferma
        </button>
        <button className={secondary} onClick={() => setConfirmNoTransfer(null)}>
          No
        </button>
      </div>
    </div>
  );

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

  const mailSent = async (b: Booking, kind: MailKind, text: string, sent: boolean) => {
    setMail(null);
    if (kind === "transfer" && sent) await act("link_sent", b);
    if (kind === "transfer" && !sent) setAskSent(b.id);
    if (kind === "decline" || kind === "cancel") setNotice(text);
    else setCardNote({ id: b.id, text });
  };
  const mailBox = (b: Booking, kind: MailKind) => (
    <div id={`mail-${b.id}`}>
      <MailBox
        key={`${b.id}-${kind}`}
        api={api}
        target={{ booking_id: b.id }}
        to={b.email}
        who={`${b.name} ${b.surname}`}
        message={messageFor(kind, b, payment)}
        onClose={() => setMail(null)}
        onSent={(text, sent) => void mailSent(b, kind, text, sent)}
      />
    </div>
  );
  const openMail = (b: Booking, kind: MailKind) => {
    setNotice("");
    setCardNote(null);
    setMail({ id: b.id, kind });
  };
  // Rifiutati e annullati finiscono in archivio: la loro email sta in cima.
  const detached = mail && (mail.kind === "decline" || mail.kind === "cancel") ? rows.find((x) => x.id === mail.id) : undefined;

  // Nuovo appuntamento: se c'è l'email, la conferma o le coordinate partono da sole.
  const afterCreate = async (message: string, created?: { id: string; mail: boolean }) => {
    setCreating(false);
    setNotice(message);
    window.scrollTo(0, 0); // l'esito è in cima
    const { list, pay } = await load();
    onChange();
    const b = created && list.find((x) => x.id === created.id);
    if (!b || !created.mail || !b.email) return;
    setNotice(`${message} Invio l'email a ${b.email}…`);
    const kind: MailKind = b.status === "awaiting_payment" ? "transfer" : "confirm";
    const code = await api.sendMail({ booking_id: b.id }, messageFor(kind, b, pay)).then((x) => x.code, () => "mail_uncertain");
    if (code) {
      setNotice(message);
      setError(mailErrorOr(code));
      setMail({ id: b.id, kind });
      return;
    }
    if (kind === "transfer") await act("link_sent", b);
    setNotice(`${message} ${kind === "transfer" ? "Coordinate inviate" : "Conferma inviata"} a ${b.email}: una copia arriva in info@jerardaceglia.it.`);
  };

  const card = (b: Booking, extra: ReactNode) => (
    <li
      key={b.id}
      id={`booking-${b.id}`}
      className={"bg-white rounded-xl border p-4 " + (b.id === openId ? "border-sage-500 ring-2 ring-sage-100" : "border-stone-200")}
    >
      <p className="font-medium">
        {b.name} {b.surname}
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
      {sharing(b).length > 0 && (
        <p className="text-xs text-clay-800 mb-3 flex items-center gap-1">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Stesso orario di{" "}
          {sharing(b).map((x) => `${x.name} ${x.surname}`).join(", ")}
        </p>
      )}
      {extra}
      {(b.status === "pending" || b.status === "proposed") && transferBox(b)}
      {confirmNoTransfer === b.id && noTransferBox(b)}
      {mail?.id === b.id && !detached && mailBox(b, mail.kind)}
      {cardNote?.id === b.id && (
        <p role="status" className="mt-3 text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-3 py-2">
          {cardNote.text}
        </p>
      )}
      {plannerFor(b)}
    </li>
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

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 space-y-8">
      <div className="flex items-center justify-between">
        <p className="text-sm text-stone-600">
          Da confermare: <strong>{pending.length}</strong> · In attesa di bonifico: <strong>{awaiting.length}</strong>
        </p>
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
          <button onClick={() => void load()} className="p-2 text-stone-500 hover:text-stone-800" aria-label="Aggiorna" title="Aggiorna">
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

      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-4 py-3">
          {notice}
        </p>
      )}

      {mail && detached && mailBox(detached, mail.kind)}

      <section>
        <h2 className="text-lg font-medium mb-3">Da confermare</h2>
        {pending.length === 0 ? (
          <p className="text-sm text-stone-500">Nessuna prenotazione da confermare.</p>
        ) : (
          <ul className="space-y-3">
            {pending.map((b) =>
              b.status === "proposed" ? (
                card(
                  b,
                  <>
                    <p className="text-xs text-clay-800 inline-flex items-center gap-1 mb-3">
                      <Clock className="w-3.5 h-3.5" /> Seduta proposta: confermala, spostala o saltala. Se non la confermi
                      prima dell'inizio si annulla da sola.
                    </p>
                    {proposedActions(b, true)}
                  </>,
                )
              ) : card(
                b,
                <>
                  <p className="text-xs text-clay-800 inline-flex items-center gap-1 mb-3">
                    <Clock className="w-3.5 h-3.5" /> Da confermare entro {shortWhen(b.confirm_deadline ?? b.starts_at)} (
                    {remaining(b.confirm_deadline ?? b.starts_at)}). Poi si annulla da sola.
                  </p>
                  {confirmDecline === b.id ? (
                    <div className="flex flex-wrap gap-2 items-center text-sm">
                      <span>Rifiutare la richiesta? L'orario torna libero.</span>
                      <button
                        className={danger}
                        disabled={busy === b.id}
                        onClick={async () => {
                          setConfirmDecline(null);
                          if (await act("decline", b)) setMail({ id: b.id, kind: "decline" });
                        }}
                      >
                        Sì, rifiuta
                      </button>
                      <button className={secondary} onClick={() => setConfirmDecline(null)}>
                        Annulla
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {confirmButtons(b)}
                      {moveButton(b)}
                      <button className={secondary} disabled={busy === b.id} onClick={() => setConfirmDecline(b.id)}>
                        Rifiuta
                      </button>
                    </div>
                  )}
                </>,
              ),
            )}
          </ul>
        )}
      </section>

      {later.length > 0 && (
        <section>
          <button onClick={() => setShowLater((v) => !v)} className="text-lg font-medium mb-3 inline-flex items-center gap-2">
            Sedute proposte più avanti ({later.length})
            <span className="text-sm font-normal text-stone-500 underline underline-offset-2">
              {showLater ? "nascondi" : "mostra"}
            </span>
          </button>
          <p className="text-xs text-stone-500 mb-3">
            Tengono già occupato l'orario. Compaiono tra le cose da confermare una settimana prima.
          </p>
          {showLater && <ul className="space-y-3">{later.map((b) => card(b, proposedActions(b, false)))}</ul>}
        </section>
      )}

      {awaiting.length > 0 && (
        <section>
          <h2 className="text-lg font-medium mb-3">In attesa di bonifico</h2>
          <ul className="space-y-3">
            {awaiting.map((b) =>
              card(
                b,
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
                    <button className={primary} disabled={busy === b.id} onClick={() => setConfirmPaid(b.id)}>
                      Bonifico ricevuto
                    </button>
                    <button className={secondary} disabled={busy === b.id} onClick={() => openMail(b, "transfer")}>
                      {b.link_sent_at ? "Reinvia le coordinate" : "Invia le coordinate per il bonifico"}
                    </button>
                    {moveButton(b)}
                    <button className={secondary} disabled={busy === b.id} onClick={() => setConfirmNoTransfer(b.id)}>
                      Conferma senza bonifico
                    </button>
                    <button className={secondary} disabled={busy === b.id} onClick={() => setConfirmCancel(b.id)}>
                      Annulla appuntamento
                    </button>
                  </div>
                  {askSent === b.id &&
                    promptBox("Hai inviato le coordinate per il bonifico?", async () => {
                      setAskSent(null);
                      await act("link_sent", b);
                    })}
                  {confirmPaid === b.id && (
                    <div className="mt-3 rounded-lg border border-sage-200 bg-sage-50 px-3 py-2 text-sm">
                      <p className="mb-2">
                        Hai ricevuto il bonifico{b.price_cents ? ` di ${formatEuro(b.price_cents)}` : ""} con causale «
                        {reasonFor(b)}»? L'appuntamento diventa confermato.
                      </p>
                      <div className="flex gap-2">
                        <button
                          className={primary}
                          disabled={busy === b.id}
                          onClick={async () => {
                            setConfirmPaid(null);
                            if (await act("mark_paid", b)) setMail({ id: b.id, kind: "confirm" });
                          }}
                        >
                          Sì, confermalo
                        </button>
                        <button className={secondary} onClick={() => setConfirmPaid(null)}>
                          No
                        </button>
                      </div>
                    </div>
                  )}
                  {confirmCancel === b.id && cancelBox(b)}
                </>,
              ),
            )}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-lg font-medium mb-3">Appuntamenti confermati</h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-stone-500">Nessun appuntamento in programma.</p>
        ) : (
          <ul className="space-y-3">
            {upcoming.map((b) =>
              card(
                b,
                <>
                  <p className="text-xs text-sage-700 mb-3">
                    {b.status === "paid" ? "Confermato e pagato." : "Confermato."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={primary + " inline-flex items-center gap-1"}
                      onClick={() => {
                        setNotice("");
                        setPlanner({ kind: "schedule", id: b.id });
                      }}
                    >
                      <CalendarPlus className="w-4 h-4" /> Fissa il prossimo appuntamento
                    </button>
                    <button className={secondary} disabled={busy === b.id} onClick={() => openMail(b, "confirm")}>
                      Scrivi la conferma
                    </button>
                    {moveButton(b)}
                    <button className={secondary} disabled={busy === b.id} onClick={() => setConfirmCancel(b.id)}>
                      Annulla appuntamento
                    </button>
                  </div>
                  {confirmCancel === b.id && cancelBox(b)}
                </>,
              ),
            )}
          </ul>
        )}
      </section>

      <section>
        <button onClick={() => setShowArchive((v) => !v)} className="text-sm text-stone-600 underline underline-offset-2">
          {showArchive ? "Nascondi l'archivio" : `Mostra l'archivio (${archive.length})`}
        </button>
        {showArchive && (
          <ul className="space-y-3 mt-3">
            {archive.map((b) =>
              card(
                b,
                <ArchiveActions b={b} busy={busy === b.id} onDelete={() => void act("delete", b)} />,
              ),
            )}
          </ul>
        )}
      </section>
    </main>
  );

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

  function cancelBox(b: Booking) {
    return (
      <div className="mt-3 flex flex-wrap gap-2 items-center text-sm">
        <span>
          Annullare l'appuntamento? L'orario torna libero.
          {b.status === "paid" ? " L'eventuale rimborso va fatto con un bonifico." : ""}
        </span>
        <button
          className={danger}
          disabled={busy === b.id}
          onClick={async () => {
            setConfirmCancel(null);
            if (await act("cancel", b)) setMail({ id: b.id, kind: "cancel" });
          }}
        >
          Sì, annulla
        </button>
        <button className={secondary} onClick={() => setConfirmCancel(null)}>
          No
        </button>
      </div>
    );
  }
}

const STATUS_TEXT: Record<string, string> = {
  declined: "Rifiutata",
  cancelled: "Annullata",
  expired: "Scaduta (non confermata o non pagata in tempo)",
  confirmed: "Svolta",
  paid: "Svolta (pagata)",
};

function ArchiveActions({ b, busy, onDelete }: { b: Booking; busy: boolean; onDelete: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-stone-500">{STATUS_TEXT[b.status] ?? b.status}</span>
      {ask ? (
        <>
          <span>
            Eliminare definitivamente?{b.first_booking_id ? "" : " Si eliminano anche tutte le sedute successive collegate."} Non si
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
        <button className="text-red-700 hover:text-red-800 underline underline-offset-2" onClick={() => setAsk(true)}>
          Elimina
        </button>
      )}
    </div>
  );
}
