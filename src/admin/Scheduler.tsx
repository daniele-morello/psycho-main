import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import type { Booking, CalendarData, PaymentSettings, RequestsApi } from "@/admin/api";
import { mainRoot, type Patient } from "@/admin/patientList";
import { checkTransfer, transferDraft, type TransferDraft } from "@/admin/transfer";
import TransferFields from "@/admin/TransferFields";
import { computeSlots, zonedToUtc } from "../../supabase/functions/_shared/slots";
import { closedHoliday } from "../../supabase/functions/_shared/holidays";
import { emailError, personNameError, phoneError } from "@/lib/validation";

// Calendario per fissare (o spostare) le sedute successive.
//
// Mostra la settimana con: fasce libere negli orari di lavoro (cliccabili),
// impegni del Google Calendar (solo "Occupato", senza titolo), periodi bloccati e
// prenotazioni (solo codice). Giorno e ora si possono anche scrivere a mano.
// Si può scegliere anche un orario già occupato: prima di salvare un popup avvisa
// e chiede conferma.

const TZ = "Europe/Rome";
const DAY = 86_400_000;
const ROW = 22; // altezza di mezz'ora, in pixel
const WEEKDAYS = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

type YMD = { y: number; m: number; d: number };

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function rome(ms: number) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, minutes: +p.hour * 60 + +p.minute };
}
const addDays = ({ y, m, d }: YMD, n: number): YMD => {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const weekdayOf = ({ y, m, d }: YMD) => ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
const mondayOf = (day: YMD) => addDays(day, 1 - weekdayOf(day));
const pad = (n: number) => String(n).padStart(2, "0");
const ymdText = ({ y, m, d }: YMD) => `${y}-${pad(m)}-${pad(d)}`;
const parseYmd = (s: string): YMD | null => {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return r ? { y: +r[1], m: +r[2], d: +r[3] } : null;
};
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const dayStart = (day: YMD) => zonedToUtc(day.y, day.m, day.d, 0, TZ);

const longFmt = new Intl.DateTimeFormat("it-IT", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const monthFmt = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, month: "long", year: "numeric" });

const MAX_MATCHES = 6;
const sameName = (a: Patient, b: Patient) =>
  `${a.name} ${a.surname}`.trim().toLowerCase() === `${b.name} ${b.surname}`.trim().toLowerCase();

type Cadence = 0 | 1 | 2 | 4; // settimane tra una seduta e l'altra (0 = solo una)

type Occurrence = {
  start: number;
  blocking: string | null; // motivo per cui non si può fissare
  occupied: string[]; // già occupato: si può scegliere, ma solo dopo il popup
  booked: boolean; // occupato da un'altra prenotazione
  warnings: string[];
};

function check(start: number, minutes: number, data: CalendarData | null, skipId?: string): Occurrence {
  const end = start + minutes * 60_000;
  const warnings: string[] = [];
  const occupied: string[] = [];
  const blocking = start <= Date.now() ? "data già passata" : null;
  let booked = false;
  if (data) {
    const hit = (a: { start: string; end: string }) => Date.parse(a.start) < end && start < Date.parse(a.end);
    const others = data.bookings.filter((b) => b.id !== skipId && hit(b));
    booked = others.length > 0;
    others.forEach((b) => occupied.push(`c'è già la prenotazione rif. ${b.ref}`));
    if (data.busy.some(hit)) occupied.push("impegno nel tuo calendario");
    const block = data.blocks.find(hit);
    if (block) occupied.push(`periodo bloccato${block.label ? ` (${block.label})` : ""}`);
    const r = rome(start);
    const holiday = closedHoliday(r.y, r.m, r.d, data.settings.closed_holidays ?? [], data.settings.patron_day);
    if (holiday) warnings.push(`festivo: ${holiday}`);
    const wd = weekdayOf(r);
    const inHours = data.hours.some(
      (h) => h.weekday === wd && toMin(h.start) <= r.minutes && r.minutes + minutes <= toMin(h.end),
    );
    if (!inHours && !holiday) warnings.push("fuori dagli orari di lavoro");
  }
  return { start, blocking, occupied, booked, warnings };
}

export default function Scheduler({
  api,
  booking,
  moving,
  suggestFrom,
  patients = [],
  payment = null,
  onDone,
  onClose,
}: {
  api: RequestsApi;
  booking?: Booking; // una prenotazione del paziente; assente = nuovo appuntamento
  moving?: Booking; // se presente: si sposta questa seduta proposta
  suggestFrom?: string; // ISO: si propone la stessa ora una settimana dopo
  patients?: Patient[]; // già in elenco, per compilare i dati con un clic
  payment?: PaymentSettings | null; // coordinate e prezzo di partenza del bonifico
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  // Senza prenotazione di partenza si crea il primo appuntamento di un paziente.
  const creating = !booking && !moving;
  const initial = useMemo(() => {
    if (moving || suggestFrom) {
      const r = rome(moving ? Date.parse(moving.starts_at) : Date.parse(suggestFrom!) + 7 * DAY);
      return { day: { y: r.y, m: r.m, d: r.d }, time: hhmm(r.minutes) };
    }
    const r = rome(Date.now() + DAY);
    return { day: { y: r.y, m: r.m, d: r.d }, time: "09:00" };
  }, [moving, suggestFrom]);
  const [patient, setPatient] = useState({ name: "", surname: "", email: "", phone: "" });
  const [linked, setLinked] = useState<Patient | null>(null); // paziente già in elenco
  const matches = linked
    ? []
    : patients.filter(
        (p) =>
          p.name.toLowerCase().includes(patient.name.trim().toLowerCase()) &&
          p.surname.toLowerCase().includes(patient.surname.trim().toLowerCase()),
      );
  const link = (p: Patient | null) => {
    setLinked(p);
    setPatient({ name: p?.name ?? "", surname: p?.surname ?? "", email: p?.email ?? "", phone: p?.phone ?? "" });
  };
  const [transfer, setTransfer] = useState(false);
  const [transferEdit, setTransferEdit] = useState<TransferDraft | null>(null); // null = non modificato
  const transferValue = transferEdit ?? transferDraft(payment);
  const transferCheck = checkTransfer(transferValue);
  // Nome mostrato sull'orario scelto: solo a schermo, finché non si salva.
  const person = moving ?? booking ?? patient;
  const selectedLabel = `${person.name} ${person.surname}`.trim();

  const [week, setWeek] = useState<YMD>(() => mondayOf(initial.day));
  const [weekData, setWeekData] = useState<CalendarData | null>(null);
  const [weekError, setWeekError] = useState("");
  const [date, setDate] = useState(ymdText(initial.day));
  const [time, setTime] = useState(initial.time);
  const [mode, setMode] = useState<Booking["mode"]>(moving?.mode ?? booking?.mode ?? "in_presenza");
  const [cadence, setCadence] = useState<Cadence>(0);
  const [count, setCount] = useState(6);
  const [seriesData, setSeriesData] = useState<CalendarData | null>(null);
  const [seriesError, setSeriesError] = useState(false);
  const [reload, setReload] = useState(0); // rilegge il calendario dopo un conflitto
  const [asking, setAsking] = useState(false); // popup "orario già occupato"
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Settimana visibile.
  useEffect(() => {
    let alive = true;
    setWeekData(null);
    setWeekError("");
    const from = dayStart(week);
    const to = dayStart(addDays(week, 7));
    api
      .calendar(new Date(from).toISOString(), new Date(to).toISOString())
      .then((d) => alive && setWeekData(d))
      .catch(() => alive && setWeekError("Non riesco a leggere il calendario. Riprova tra poco."));
    return () => {
      alive = false;
    };
  }, [api, week, reload]);

  const minutes = weekData?.settings.session_minutes ?? seriesData?.settings.session_minutes ?? 50;

  // Date della seduta o della serie.
  const starts = useMemo(() => {
    const day = parseYmd(date);
    if (!day || !/^\d{2}:\d{2}$/.test(time)) return [];
    const n = cadence === 0 || moving ? 1 : Math.min(26, Math.max(2, count));
    return Array.from({ length: n }, (_, k) => {
      const dd = addDays(day, k * 7 * (cadence || 1));
      return zonedToUtc(dd.y, dd.m, dd.d, toMin(time), TZ);
    });
  }, [date, time, cadence, count, moving]);

  // Occupazione su tutto il periodo della serie, per segnalare i conflitti.
  const seriesKey = starts.length ? `${starts[0]}-${starts[starts.length - 1]}` : "";
  useEffect(() => {
    if (!starts.length) return;
    let alive = true;
    setSeriesData(null);
    setSeriesError(false);
    const from = starts[0] - DAY;
    const to = starts[starts.length - 1] + DAY;
    const timer = setTimeout(() => {
      api
        .calendar(new Date(from).toISOString(), new Date(to).toISOString())
        .then((d) => alive && setSeriesData(d))
        .catch(() => alive && setSeriesError(true));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, seriesKey, reload]);

  const occurrences = starts.map((s) => check(s, minutes, seriesData, moving?.id));
  // In una serie, di base si escludono le date con un conflitto; si possono
  // riattivare. Una seduta sola resta sempre scelta: avvisa il popup.
  useEffect(() => {
    setExcluded(
      new Set(
        occurrences.length === 1
          ? []
          : occurrences
              .filter((o) => o.occupied.length || o.warnings.some((w) => !w.startsWith("fuori")))
              .map((o) => o.start),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesKey, seriesData, cadence]);

  const chosen = occurrences.filter((o) => !o.blocking && !excluded.has(o.start));
  const conflicts = chosen.filter((o) => o.occupied.length > 0);

  // L'email serve per le sedute online (link della videochiamata). In presenza è
  // facoltativa: si controlla solo se è stata scritta.
  const askEmail = !creating && !moving && !booking?.email && mode === "online";
  const emailIssue = mode === "online" || patient.email.trim() ? emailError(patient.email) : "";
  const patientErrors = creating
    ? [
        personNameError(patient.name, "nome"),
        personNameError(patient.surname, "cognome"),
        emailIssue,
        phoneError(patient.phone),
        ...(transfer ? transferCheck.errors : []),
      ].filter(Boolean)
    : askEmail && emailIssue
      ? [emailIssue]
      : [];
  const [showPatientErrors, setShowPatientErrors] = useState(false);

  // Orario occupato (o calendario non leggibile): prima il popup, poi si salva.
  const submit = () => {
    if (patientErrors.length) {
      setShowPatientErrors(true);
      return;
    }
    if (conflicts.length || seriesError) setAsking(true);
    else void save();
  };

  const save = async () => {
    setAsking(false);
    const allowOverlap = chosen.some((o) => o.booked);
    setSaving(true);
    setError("");
    const iso = chosen.map((o) => new Date(o.start).toISOString());
    const result = creating
      ? await api.createBooking({
          name: patient.name.trim(),
          surname: patient.surname.trim(),
          email: patient.email.trim(),
          phone: patient.phone.trim(),
          mode,
          transfer,
          start: iso[0],
          allow_overlap: allowOverlap,
          transfer_details: transfer ? transferCheck.details : undefined,
          patient_ids: linked
            ? [mainRoot(linked), ...linked.roots.filter((id) => id !== mainRoot(linked))]
            : undefined,
        })
      : moving
        ? await api.move(moving.id, iso[0], allowOverlap)
        : await api.schedule(booking!.id, mode, iso, allowOverlap, askEmail ? patient.email.trim() : undefined);
    setSaving(false);
    if (result.code) {
      if (result.code === "slot_taken") setReload((n) => n + 1);
      setError(
        result.code === "slot_taken"
          ? "Uno degli orari è stato occupato nel frattempo. Controlla il calendario e riprova."
          : result.code === "wrong_status"
            ? "La prenotazione è cambiata nel frattempo: chiudi e riapri."
            : result.code === "too_late_to_pay"
              ? "Con questo orario non resta tempo per il bonifico: scegli un giorno più avanti oppure conferma senza bonifico."
              : result.code === "payment_not_configured"
                ? "Per chiedere il bonifico servono prezzo, intestatario e IBAN. In alternativa scegli «Conferma subito»."
                : result.code === "email_required"
                  ? "Per una seduta online serve l'email del paziente."
                : result.code === "invalid"
                  ? "Controlla i dati del paziente."
                  : "Non è stato possibile salvare. Riprova.",
      );
      return;
    }
    if (creating) {
      onDone(
        transfer
          ? "Appuntamento creato: è in «In attesa di bonifico». Invia le coordinate al paziente."
          : "Appuntamento creato e confermato. Usa «Scrivi la conferma» per avvisare il paziente.",
      );
      return;
    }
    onDone(
      moving
        ? moving.status === "proposed"
          ? "Seduta spostata. Resta da confermare."
          : moving.status === "pending"
            ? "Richiesta spostata al nuovo orario. Resta da confermare: avvisa la persona del cambio."
            : "Appuntamento spostato. Avvisa la persona del nuovo orario con «Scrivi il nuovo orario»."
        : chosen.length === 1
          ? "Seduta proposta. La troverai tra le cose da confermare una settimana prima."
          : `${chosen.length} sedute proposte. Ognuna comparirà tra le cose da confermare una settimana prima.`,
    );
  };

  const button = "px-3 py-1.5 rounded-full text-sm border disabled:opacity-60";
  const primary = button + " bg-sage-700 border-sage-700 text-white hover:bg-sage-800";
  const secondary = button + " bg-white border-stone-300 hover:border-sage-400";
  const chip = (active: boolean) =>
    "px-3 py-1.5 rounded-full text-sm border " +
    (active ? "bg-sage-700 border-sage-700 text-white" : "bg-white border-stone-300 hover:border-sage-400");

  return (
    <div className="mt-3 rounded-xl border border-sage-200 bg-sage-50/40 p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">
            {creating ? "Nuovo appuntamento" : moving ? "Sposta l'appuntamento" : "Fissa il prossimo appuntamento"}
          </h3>
          <p className="text-xs text-stone-600">
            {booking ? `${booking.name} ${booking.surname} · ` : moving ? `${moving.name} ${moving.surname} · ` : ""}
            Clicca un orario nel calendario oppure scrivi giorno e ora a mano. Se è già occupato ti avviso prima di
            salvare.
          </p>
        </div>
        <button onClick={onClose} className="p-1 text-stone-500 hover:text-stone-800" aria-label="Chiudi">
          <X className="w-4 h-4" />
        </button>
      </div>

      {creating && (
        <div className="space-y-2">
          <p className="text-sm text-stone-600">Paziente</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {(
              [
                ["name", "Nome", "text", true],
                ["surname", "Cognome", "text", true],
                ["email", "Email", "email", mode === "online"],
                ["phone", "Telefono", "tel", false],
              ] as const
            ).map(([key, label, type, required]) => (
              <label key={key} className="text-sm">
                <span className="block text-stone-600 mb-1">
                  {label} {required ? "*" : key === "email" ? "(facoltativa)" : "(facoltativo)"}
                </span>
                <input
                  type={type}
                  autoComplete="off"
                  aria-required={required}
                  readOnly={!!linked && (key === "name" || key === "surname")}
                  value={patient[key]}
                  onChange={(e) => setPatient((p) => ({ ...p, [key]: e.target.value }))}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 bg-white read-only:bg-stone-100"
                />
              </label>
            ))}
          </div>
          {linked ? (
            <p className="text-sm text-sage-800 bg-sage-50 border border-sage-200 rounded-lg px-3 py-2">
              Paziente già in elenco: l'appuntamento si aggiunge alla sua scheda. Se cambi email o telefono, si aggiornano
              anche lì.{" "}
              <button type="button" onClick={() => link(null)} className="underline underline-offset-2">
                Scegli un'altra persona
              </button>
            </p>
          ) : (
            matches.length > 0 && (
              <div>
                <p className="text-xs text-stone-600 mb-1">Già in elenco: clicca sul nome per compilare i dati.</p>
                <div className="flex flex-wrap gap-2">
                  {matches.slice(0, MAX_MATCHES).map((p) => (
                    <button key={p.key} type="button" className={secondary} onClick={() => link(p)}>
                      {p.name} {p.surname}
                      {/* Stesso nome: un contatto per distinguerli. */}
                      {patients.some((x) => x !== p && sameName(x, p)) && (
                        <span className="text-stone-500"> · {p.email ?? p.phone ?? "nessun contatto"}</span>
                      )}
                    </button>
                  ))}
                  {matches.length > MAX_MATCHES && (
                    <span className="self-center text-xs text-stone-500">
                      e altri {matches.length - MAX_MATCHES}: scrivi il nome per cercarli
                    </span>
                  )}
                </div>
              </div>
            )
          )}
          <p className="text-xs text-stone-500">
            * Obbligatorio. L'email serve solo per gli appuntamenti online. Niente note o motivi della richiesta.
          </p>
        </div>
      )}

      <WeekGrid
        week={week}
        data={weekData}
        error={weekError}
        selected={starts}
        selectedLabel={selectedLabel}
        movingId={moving?.id}
        onPrev={() => setWeek((w) => addDays(w, -7))}
        onNext={() => setWeek((w) => addDays(w, 7))}
        onPick={(ms) => {
          const r = rome(ms);
          setDate(ymdText(r));
          setTime(hhmm(r.minutes));
        }}
      />

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-sm">
          <span className="block text-stone-600 mb-1">Giorno</span>
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              const d = parseYmd(e.target.value);
              if (d) setWeek(mondayOf(d));
            }}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 bg-white"
          />
        </label>
        <label className="text-sm">
          <span className="block text-stone-600 mb-1">Ora di inizio</span>
          <input
            type="time"
            step={300}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="w-full rounded-lg border border-stone-300 px-3 py-2 bg-white"
          />
        </label>
      </div>

      {!moving && (
        <>
          <div>
            <p className="text-sm text-stone-600 mb-1">Modalità</p>
            <div className="flex flex-wrap gap-2">
              <button className={chip(mode === "in_presenza")} onClick={() => setMode("in_presenza")}>
                In presenza
              </button>
              <button className={chip(mode === "online")} onClick={() => setMode("online")}>
                Online
              </button>
            </div>
          </div>

          {askEmail && (
            <label className="block text-sm">
              <span className="block text-stone-600 mb-1">Email del paziente *</span>
              <input
                type="email"
                autoComplete="off"
                aria-required
                value={patient.email}
                onChange={(e) => setPatient((p) => ({ ...p, email: e.target.value }))}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 bg-white"
              />
              <span className="block text-xs text-stone-500 mt-1">
                Serve per la seduta online e non è ancora nella sua scheda: verrà aggiunta.
              </span>
            </label>
          )}

          {creating && (
            <div>
              <p className="text-sm text-stone-600 mb-1">Conferma</p>
              <div className="flex flex-wrap gap-2">
                <button className={chip(!transfer)} onClick={() => setTransfer(false)}>
                  Conferma subito
                </button>
                <button className={chip(transfer)} onClick={() => setTransfer(true)}>
                  Chiedi il bonifico
                </button>
              </div>
              {transfer && (
                <div className="mt-3">
                  <TransferFields value={transferValue} onChange={setTransferEdit} />
                </div>
              )}
            </div>
          )}

          {!creating && (
          <div>
            <p className="text-sm text-stone-600 mb-1">Ripeti</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  [0, "Solo questa volta"],
                  [1, "Ogni settimana"],
                  [2, "Ogni 2 settimane"],
                  [4, "Ogni 4 settimane"],
                ] as [Cadence, string][]
              ).map(([value, label]) => (
                <button key={value} className={chip(cadence === value)} onClick={() => setCadence(value)}>
                  {label}
                </button>
              ))}
            </div>
            {cadence !== 0 && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                Numero di sedute
                <input
                  type="number"
                  min={2}
                  max={26}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value) || 2)}
                  className="w-20 rounded-lg border border-stone-300 px-2 py-1 bg-white"
                />
                <span className="text-xs text-stone-500">(massimo 26)</span>
              </label>
            )}
          </div>
          )}
        </>
      )}

      {occurrences.length > 0 && (
        <div>
          <p className="text-sm text-stone-600 mb-1">
            {occurrences.length === 1 ? "Seduta" : "Sedute"} da {creating ? "fissare" : moving ? "spostare" : "proporre"}
          </p>
          <ul className="space-y-1">
            {occurrences.map((o) => {
              const off = !!o.blocking || excluded.has(o.start);
              return (
                <li key={o.start} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!off}
                    disabled={!!o.blocking || occurrences.length === 1}
                    onChange={() =>
                      setExcluded((prev) => {
                        const next = new Set(prev);
                        if (next.has(o.start)) next.delete(o.start);
                        else next.add(o.start);
                        return next;
                      })
                    }
                    aria-label="Includi questa data"
                  />
                  <span className={off ? "text-stone-400 line-through" : ""}>
                    <span className="first-letter:uppercase inline-block">{longFmt.format(new Date(o.start))}</span>
                  </span>
                  {(o.blocking || o.occupied.length > 0 || o.warnings.length > 0) && (
                    <span className={"text-xs mt-0.5 " + (o.blocking ? "text-red-700" : "text-clay-800")}>
                      {[o.blocking, ...o.occupied, ...o.warnings].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {!seriesData && (
            <p className={"text-xs mt-1 " + (seriesError ? "text-red-700" : "text-stone-500")}>
              {seriesError ? "Non riesco a controllare se l'orario è occupato." : "Controllo il calendario…"}
            </p>
          )}
        </div>
      )}

      {moving ? (
        moving.status !== "proposed" && (
          <p className="text-xs text-stone-600">
            L'appuntamento mantiene il suo stato{moving.status === "awaiting_payment" ? " e la scadenza del pagamento si adatta al nuovo orario" : ""}.
            Il vecchio orario torna libero. Dopo lo spostamento ti preparo l'email per avvisare la persona.
          </p>
        )
      ) : creating ? (
        <p className="text-xs text-stone-600">
          {transfer
            ? "L'appuntamento va in «In attesa di bonifico»: da lì invii le coordinate e lo confermi quando arriva il bonifico."
            : "L'appuntamento viene creato già confermato. Dopo potrai fissare le sedute successive."}
        </p>
      ) : (
        <p className="text-xs text-stone-600">
          Le sedute restano <strong>da confermare</strong>: tengono occupato l'orario (nessuno può prenotarlo dal sito) e una
          settimana prima compaiono tra le cose da fare, dove le confermi, le sposti o le salti.
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {showPatientErrors && patientErrors.length > 0 && (
        <ul role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 space-y-0.5">
          {patientErrors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          className={primary}
          disabled={saving || chosen.length === 0 || (!seriesData && !seriesError)}
          onClick={submit}
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : creating ? (
            "Crea l'appuntamento"
          ) : moving ? (
            "Sposta qui"
          ) : chosen.length > 1 ? (
            `Proponi ${chosen.length} sedute`
          ) : (
            "Proponi la seduta"
          )}
        </button>
        <button className={secondary} onClick={onClose}>
          Annulla
        </button>
      </div>

      {asking && (
        <OccupiedDialog
          conflicts={conflicts}
          unchecked={seriesError}
          onConfirm={() => void save()}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  );
}

// Avviso prima di usare un orario già occupato. <dialog> nativo: Esc chiude e il
// resto della pagina non è raggiungibile finché è aperto.
function OccupiedDialog({
  conflicts,
  unchecked,
  onConfirm,
  onCancel,
}: {
  conflicts: Occurrence[];
  unchecked: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="occupied-title"
      className="!m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl p-5 text-stone-800 shadow-xl backdrop:bg-black/40"
    >
      <h3 id="occupied-title" className="font-medium text-lg flex items-center gap-2 mb-2">
        <AlertTriangle className="w-5 h-5 text-clay-700 shrink-0" />
        {unchecked ? "Orario non controllato" : conflicts.length > 1 ? "Orari già occupati" : "Orario già occupato"}
      </h3>
      {unchecked ? (
        <p className="text-sm">Non riesco a leggere il calendario: l'orario potrebbe essere già occupato.</p>
      ) : (
        <ul className="text-sm space-y-2">
          {conflicts.map((o) => (
            <li key={o.start}>
              <strong className="font-medium block first-letter:uppercase">{longFmt.format(new Date(o.start))}</strong>
              {o.occupied.join(" · ")}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm mt-3">Vuoi usarlo lo stesso?{!unchecked && " Quello che c'è già non viene modificato."}</p>
      <div className="flex flex-wrap justify-end gap-2 mt-4">
        <button
          autoFocus
          className="px-3 py-1.5 rounded-full text-sm border bg-white border-stone-300 hover:border-sage-400"
          onClick={onCancel}
        >
          Scelgo un altro orario
        </button>
        <button
          className="px-3 py-1.5 rounded-full text-sm border bg-sage-700 border-sage-700 text-white hover:bg-sage-800"
          onClick={onConfirm}
        >
          Sì, usalo lo stesso
        </button>
      </div>
    </dialog>
  );
}

function WeekGrid({
  week,
  data,
  error,
  selected,
  selectedLabel,
  movingId,
  onPrev,
  onNext,
  onPick,
}: {
  week: YMD;
  data: CalendarData | null;
  error: string;
  selected: number[];
  selectedLabel: string; // vuoto finché non si scrive il nome
  movingId?: string;
  onPrev: () => void;
  onNext: () => void;
  onPick: (ms: number) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));

  // Ore mostrate: almeno 8-20, allargate agli orari di lavoro.
  let first = 8 * 60;
  let last = 20 * 60;
  for (const h of data?.hours ?? []) {
    first = Math.min(first, Math.floor(toMin(h.start) / 60) * 60);
    last = Math.max(last, Math.ceil(toMin(h.end) / 60) * 60);
  }
  const height = ((last - first) / 30) * ROW;

  const free = useMemo(() => {
    if (!data) return [];
    const from = dayStart(week);
    const unavailable = [...data.busy, ...data.blocks, ...data.bookings.filter((b) => b.id !== movingId)].map((x) => ({
      start: Date.parse(x.start),
      end: Date.parse(x.end),
    }));
    return computeSlots({
      now: from,
      timezone: TZ,
      sessionMinutes: data.settings.session_minutes,
      bufferMinutes: data.settings.buffer_minutes,
      minNoticeHours: 0,
      maxDaysAhead: 6,
      hours: data.hours,
      unavailable,
      closedHolidays: data.settings.closed_holidays ?? [],
      patronDay: data.settings.patron_day,
    }).filter((s) => s > Date.now());
  }, [data, week, movingId]);

  // Parte di un intervallo che cade in quel giorno, in minuti locali.
  const place = (day: YMD, startMs: number, endMs: number) => {
    const ds = dayStart(day);
    const de = dayStart(addDays(day, 1));
    const s = Math.max(startMs, ds);
    const e = Math.min(endMs, de);
    if (e <= s) return null;
    const sm = rome(s).minutes;
    const em = e >= de ? 24 * 60 : rome(e).minutes;
    const top = Math.max(sm, first);
    const bottom = Math.min(em, last);
    if (bottom <= top) return null;
    return { top: ((top - first) / 30) * ROW, height: Math.max(((bottom - top) / 30) * ROW, 14) };
  };

  // Clic su un punto qualsiasi del giorno (anche occupato): la mezz'ora cliccata.
  const pickAt = (day: YMD) => (e: MouseEvent<HTMLDivElement>) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const min = Math.min(last - 30, first + Math.floor(y / ROW) * 30);
    onPick(zonedToUtc(day.y, day.m, day.d, min, TZ));
  };

  // Due prenotazioni nello stesso orario si mostrano affiancate.
  const lane = (b: CalendarData["bookings"][number], i: number, list: CalendarData["bookings"]) => {
    const hit = (x: typeof b) => Date.parse(x.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(x.end);
    if (list.slice(0, i).some(hit)) return { left: "50%" };
    return list.slice(i + 1).some(hit) ? { right: "50%" } : {};
  };

  const sessionMs = (data?.settings.session_minutes ?? 50) * 60_000;
  const today = rome(Date.now());

  return (
    <div className="rounded-lg border border-stone-200 bg-white">
      <div className="flex items-center justify-between px-3 py-2 border-b border-stone-200">
        <button onClick={onPrev} className="p-1 text-stone-600 hover:text-stone-900" aria-label="Settimana precedente">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <p className="text-sm font-medium first-letter:uppercase">
          {monthFmt.format(new Date(dayStart(week) + 3 * DAY))}
        </p>
        <button onClick={onNext} className="p-1 text-stone-600 hover:text-stone-900" aria-label="Settimana successiva">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-2 text-[11px] text-stone-600 border-b border-stone-100">
        <Legend className="border border-dashed border-sage-500 bg-sage-50" text="Libero" />
        <Legend className="bg-stone-300" text="Occupato nel tuo calendario" />
        <Legend className="bg-stripes border border-stone-300" text="Bloccato" />
        <Legend className="bg-clay-200" text="Prenotazione" />
        <Legend className="bg-sage-700" text="Scelta" />
      </div>

      {error ? (
        <p className="p-4 text-sm text-red-700">{error}</p>
      ) : !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-5 h-5 animate-spin text-sage-600" />
        </div>
      ) : (
        <>
          {data.google !== "ok" && (
            <p className="px-3 py-2 text-xs text-clay-800 bg-clay-50">
              Il tuo Google Calendar non è leggibile in questo momento: gli impegni personali non sono mostrati.
            </p>
          )}
          <div className="overflow-x-auto overflow-y-hidden">
            <div className="flex min-w-[560px] pb-2">
              <div className="w-12 shrink-0 pt-10">
                <div className="relative" style={{ height }}>
                  {Array.from({ length: (last - first) / 60 + 1 }, (_, i) => (
                    <span
                      key={i}
                      className="absolute right-1 -translate-y-1/2 text-[10px] text-stone-400"
                      style={{ top: i * 2 * ROW }}
                    >
                      {pad(first / 60 + i)}:00
                    </span>
                  ))}
                </div>
              </div>
              {days.map((day) => {
                const wd = weekdayOf(day);
                const holiday = closedHoliday(day.y, day.m, day.d, data.settings.closed_holidays ?? [], data.settings.patron_day);
                const isToday = day.y === today.y && day.m === today.m && day.d === today.d;
                return (
                  <div key={ymdText(day)} className="flex-1 min-w-0 border-l border-stone-100">
                    <div className={"h-10 px-1 text-center text-xs leading-tight pt-1 " + (isToday ? "text-sage-800 font-semibold" : "text-stone-600")}>
                      {WEEKDAYS[wd - 1]} {day.d}
                      {holiday && <span className="block text-[10px] text-clay-800 truncate" title={holiday}>festivo</span>}
                    </div>
                    <div className="relative cursor-pointer" style={{ height }} onClick={pickAt(day)}>
                      {Array.from({ length: (last - first) / 30 }, (_, i) => (
                        <div
                          key={i}
                          className={"absolute inset-x-0 " + (i % 2 ? "border-t border-stone-50" : "border-t border-stone-100")}
                          style={{ top: i * ROW }}
                        />
                      ))}
                      {data.hours
                        .filter((h) => h.weekday === wd && !holiday)
                        .map((h, i) => {
                          const pos = place(day, zonedToUtc(day.y, day.m, day.d, toMin(h.start), TZ), zonedToUtc(day.y, day.m, day.d, toMin(h.end), TZ));
                          return pos && <div key={`w${i}`} className="absolute inset-x-0 bg-sage-50/60" style={pos} />;
                        })}
                      {data.busy.map((b, i) => {
                        const pos = place(day, Date.parse(b.start), Date.parse(b.end));
                        return (
                          pos && (
                            <div key={`g${i}`} className="absolute inset-x-0.5 rounded bg-stone-300/90 text-[10px] text-stone-700 px-1 overflow-hidden" style={pos}>
                              Occupato
                            </div>
                          )
                        );
                      })}
                      {data.blocks.map((b, i) => {
                        const pos = place(day, Date.parse(b.start), Date.parse(b.end));
                        return (
                          pos && (
                            <div key={`k${i}`} className="absolute inset-x-0.5 rounded bg-stripes border border-stone-300 text-[10px] text-stone-700 px-1 overflow-hidden" style={pos}>
                              {b.label || "Bloccato"}
                            </div>
                          )
                        );
                      })}
                      {data.bookings
                        .filter((b) => b.id !== movingId)
                        .map((b, i, list) => {
                          const pos = place(day, Date.parse(b.start), Date.parse(b.end));
                          return (
                            pos && (
                              <button
                                key={b.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPick(Date.parse(b.start));
                                }}
                                className={
                                  "absolute inset-x-0.5 rounded text-[10px] px-1 text-left align-top overflow-hidden " +
                                  (b.status === "proposed" || b.status === "pending"
                                    ? "bg-clay-100 border border-dashed border-clay-400 text-clay-900"
                                    : "bg-clay-200 text-clay-900")
                                }
                                style={{ ...pos, ...lane(b, i, list) }}
                                title={b.status === "proposed" ? "Proposta, da confermare" : b.status === "pending" ? "Richiesta da confermare" : "Confermata"}
                              >
                                rif. {b.ref}
                              </button>
                            )
                          );
                        })}
                      {free
                        .filter((s) => {
                          const r = rome(s);
                          return r.y === day.y && r.m === day.m && r.d === day.d;
                        })
                        .map((s) => {
                          const pos = place(day, s, s + sessionMs);
                          return (
                            pos && (
                              <button
                                key={`f${s}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPick(s);
                                }}
                                className="absolute inset-x-0.5 rounded border border-dashed border-sage-500 bg-sage-50 hover:bg-sage-100 text-[10px] text-sage-800 px-1 text-left overflow-hidden"
                                style={pos}
                              >
                                {hhmm(rome(s).minutes)}
                              </button>
                            )
                          );
                        })}
                      {selected.map((s) => {
                        const pos = place(day, s, s + sessionMs);
                        return (
                          pos && (
                            <div
                              key={`s${s}`}
                              className="absolute inset-x-0.5 rounded bg-sage-700 text-white text-[10px] leading-tight px-1 py-0.5 break-words overflow-hidden pointer-events-none shadow"
                              style={pos}
                            >
                              {hhmm(rome(s).minutes)} {selectedLabel || <em>Nome Cognome</em>}
                            </div>
                          )
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Legend({ className, text }: { className: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={"inline-block w-3 h-3 rounded-sm " + className} />
      {text}
    </span>
  );
}
