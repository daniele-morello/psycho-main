import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import type { Booking, CalendarData, PaymentSettings, RequestsApi } from "@/admin/api";
import { addDays, DAY, dayStart, hhmm, parseYmd, rome, toMin, TZ, weekdayOf, ymdText, type YMD } from "@/admin/dates";
import { mainRoot, type Patient } from "@/admin/patientList";
import { checkTransfer, transferDraft, type TransferDraft } from "@/admin/transfer";
import TransferFields from "@/admin/TransferFields";
import WeekGrid from "@/admin/WeekGrid";
import { transferReason } from "@/lib/paymentText";
import { zonedToUtc } from "../../supabase/functions/_shared/slots";
import { closedHoliday } from "../../supabase/functions/_shared/holidays";
import { emailError, personNameError, phoneError } from "@/lib/validation";

// Calendario per fissare (o spostare) le sedute successive.
//
// Mostra il calendario (cliccabile; dove è vuoto l'orario è libero) con: impegni del Google Calendar (solo "Occupato", senza titolo), periodi bloccati e
// appuntamenti con il nome. L'orario scelto si può trascinare; giorno e ora si possono anche scrivere a mano.
// Si può scegliere anche un orario già occupato: prima di salvare un popup avvisa
// e chiede conferma.

const longFmt = new Intl.DateTimeFormat("it-IT", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const WINDOW = 14; // giorni mostrati, il primo è oggi
const rangeFmt = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, day: "numeric", month: "long" });
const today = (): YMD => {
  const { y, m, d } = rome(Date.now());
  return { y, m, d };
};
// Inizio della finestra che contiene quel giorno, contando da oggi a blocchi di 14.
const windowOf = (day: YMD): YMD => {
  const first = today();
  const n = Math.round((dayStart(day) - dayStart(first)) / DAY);
  return addDays(first, Math.max(0, Math.floor(n / WINDOW)) * WINDOW);
};

const sameName = (a: { name: string; surname: string }, b: { name: string; surname: string }) =>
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
    others.forEach((b) => occupied.push(`c'è già ${b.name}`));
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
  startAt,
  patients = [],
  payment = null,
  onDone,
  onMove,
  onClose,
}: {
  api: RequestsApi;
  booking?: Booking; // una prenotazione del paziente; assente = nuovo appuntamento
  moving?: Booking; // se presente: si sposta questa seduta proposta
  suggestFrom?: string; // ISO: si propone la stessa ora una settimana dopo
  startAt?: number; // orario cliccato nel calendario
  patients?: Patient[]; // già in elenco, per compilare i dati con un clic
  payment?: PaymentSettings | null; // coordinate e prezzo di partenza del bonifico
  // created: appuntamento nuovo; mail = va avvisato il paziente via email
  onDone: (message: string, created?: { id: string; mail: boolean }) => void;
  // Se presente, lo spostamento non si salva qui: prima si prepara l'email.
  onMove?: (start: string, allowOverlap: boolean) => void;
  onClose: () => void;
}) {
  // Senza prenotazione di partenza si crea il primo appuntamento di un paziente.
  const creating = !booking && !moving;
  const initial = useMemo(() => {
    if (moving || suggestFrom) {
      const r = rome(Date.parse(moving ? moving.starts_at : suggestFrom!));
      let day: YMD = { y: r.y, m: r.m, d: r.d };
      // Stesso giorno e ora, la prima settimana non ancora passata.
      if (!moving) do day = addDays(day, 7); while (dayStart(day) <= Date.now());
      return { day, time: hhmm(r.minutes) };
    }
    const r = rome(startAt ?? Date.now() + DAY);
    return { day: { y: r.y, m: r.m, d: r.d }, time: startAt ? hhmm(r.minutes) : "09:00" };
  }, [moving, suggestFrom, startAt]);
  const [patient, setPatient] = useState({ name: "", surname: "", email: "", phone: "" });
  const [linked, setLinked] = useState<Patient | null>(null); // paziente già in elenco
  // Nome scritto a mano uguale a uno già in elenco: si invita a usare il menù.
  const alreadyListed = !linked && !!patient.name.trim() && !!patient.surname.trim() && patients.some((p) => sameName(p, patient));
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

  const spotted = useRef(false); // resta anche cambiando periodo
  const [first, setFirst] = useState<YMD>(() => windowOf(initial.day));
  const days = useMemo(() => Array.from({ length: WINDOW }, (_, i) => addDays(first, i)), [first]);
  const [weekData, setWeekData] = useState<CalendarData | null>(null);
  const [weekError, setWeekError] = useState("");
  const [date, setDate] = useState(ymdText(initial.day));
  const [time, setTime] = useState(initial.time);
  const [mode, setMode] = useState<Booking["mode"]>(moving?.mode ?? booking?.mode ?? "in_presenza");
  const [cadence, setCadence] = useState<Cadence>(0);
  const [count, setCount] = useState(6);
  // Una seduta sola nasce come un nuovo appuntamento: confermata subito o con la
  // richiesta di bonifico. Solo le serie restano proposte, da confermare una a una.
  const instant = creating || (!moving && cadence === 0);
  const contactEmail = (booking?.email ?? patient.email).trim();
  const [seriesData, setSeriesData] = useState<CalendarData | null>(null);
  const [seriesError, setSeriesError] = useState(false);
  const [reload, setReload] = useState(0); // rilegge il calendario dopo un conflitto
  const [asking, setAsking] = useState(false); // popup "orario già occupato"
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Periodo visibile.
  useEffect(() => {
    let alive = true;
    setWeekData(null);
    setWeekError("");
    const from = dayStart(first);
    const to = dayStart(addDays(first, WINDOW));
    api
      .calendar(new Date(from).toISOString(), new Date(to).toISOString())
      .then((d) => alive && setWeekData(d))
      .catch(() => alive && setWeekError("Non riesco a leggere il calendario. Riprova tra poco."));
    return () => {
      alive = false;
    };
  }, [api, first, reload]);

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
    : [...(askEmail && emailIssue ? [emailIssue] : []), ...(instant && transfer ? transferCheck.errors : [])];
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
    const iso = chosen.map((o) => new Date(o.start).toISOString());
    if (moving && onMove) return onMove(iso[0], allowOverlap);
    setSaving(true);
    setError("");
    const result: { code?: string; id?: string } = instant
      ? await api.createBooking({
          name: (booking ?? patient).name.trim(),
          surname: (booking ?? patient).surname.trim(),
          email: contactEmail,
          phone: booking ? "" : patient.phone.trim(), // vuoto: il telefono in scheda non cambia
          mode,
          transfer,
          start: iso[0],
          allow_overlap: allowOverlap,
          transfer_details: transfer ? transferCheck.details : undefined,
          patient_ids: booking
            ? [booking.first_booking_id ?? booking.id]
            : linked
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
                ? "Per chiedere il bonifico servono prezzo, intestatario e IBAN. In alternativa scegli «Prenota subito»."
                : result.code === "email_required"
                  ? "Per una seduta online serve l'email del paziente."
                : result.code === "invalid"
                  ? "Controlla i dati del paziente."
                  : "Non è stato possibile salvare. Riprova.",
      );
      return;
    }
    if (instant) {
      onDone(
        "Appuntamento creato.",
        result.id ? { id: result.id, mail: !!contactEmail } : undefined,
      );
      return;
    }
    onDone(
      moving
        ? "Seduta spostata. Resta da confermare."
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
            Clicca un orario nel calendario, trascina quello scelto oppure scrivi giorno e ora a mano. Se è già occupato ti avviso prima di
            salvare.
          </p>
        </div>
        <button onClick={onClose} className="p-1 text-stone-500 hover:text-stone-800" aria-label="Chiudi">
          <X className="w-4 h-4" />
        </button>
      </div>

      {creating && (
        <div className="space-y-2">
          {patients.length > 0 && (
            <label className="block text-sm">
              <span className="block text-stone-600 mb-1">Paziente</span>
              <select
                value={linked?.key ?? ""}
                onChange={(e) => link(patients.find((p) => p.key === e.target.value) ?? null)}
                className={"w-full sm:w-[calc(50%-0.375rem)] rounded-lg border border-stone-300 px-3 py-2 bg-white " + (linked ? "" : "italic")}
              >
                <option value="" className="italic">Nuovo paziente</option>
                {patients.map((p) => (
                  <option key={p.key} value={p.key} className="not-italic">
                    {p.name} {p.surname}
                    {/* Stesso nome: un contatto per distinguerli. */}
                    {patients.some((x) => x !== p && sameName(x, p)) ? ` · ${p.email ?? p.phone ?? "nessun contatto"}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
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
          {linked && (
            <p className="text-xs text-sage-800">
              L'appuntamento si aggiunge alla sua scheda. Se cambi email o telefono, si aggiornano anche lì.
            </p>
          )}
          {alreadyListed && (
            <p className="text-sm text-clay-800 bg-clay-50 border border-clay-200 rounded-lg px-3 py-2">
              C'è già un paziente con questo nome: se è la stessa persona, sceglila dal menù qui sopra.
            </p>
          )}
          <p className="text-xs text-stone-500">
            * Obbligatorio. L'email serve solo per gli appuntamenti online. Niente note o motivi della richiesta.
          </p>
        </div>
      )}

      <div className="rounded-lg border border-stone-200 bg-white">
        <div className="flex items-center justify-between px-2 py-1 border-b border-stone-200">
          <button
            onClick={() => setFirst((d) => windowOf(addDays(d, -WINDOW)))}
            disabled={dayStart(first) <= dayStart(today())}
            className="p-2 text-stone-600 hover:text-stone-900 disabled:opacity-30"
            aria-label="14 giorni precedenti"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <p className="text-sm font-medium">
            {rangeFmt.format(new Date(dayStart(days[0])))} – {rangeFmt.format(new Date(dayStart(days[WINDOW - 1])))}
          </p>
          <button
            onClick={() => setFirst((d) => addDays(d, WINDOW))}
            className="p-2 text-stone-600 hover:text-stone-900"
            aria-label="14 giorni successivi"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
        {weekError ? (
          <p className="p-4 text-sm text-red-700">{weekError}</p>
        ) : !weekData ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-5 h-5 animate-spin text-sage-600" />
          </div>
        ) : (
          <WeekGrid
            days={days}
            data={weekData}
            selected={starts}
            selectedLabel={selectedLabel}
            movingId={moving?.id}
            spotted={spotted}
            onPick={(ms) => {
              const r = rome(ms);
              setDate(ymdText(r));
              setTime(hhmm(r.minutes));
            }}
          />
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-sm">
          <span className="block text-stone-600 mb-1">Giorno</span>
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              const d = parseYmd(e.target.value);
              if (d) setFirst(windowOf(d));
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

          {instant && (
            <div>
              <p className="text-sm text-stone-600 mb-1">Conferma</p>
              <div className="flex flex-wrap gap-2">
                <button className={chip(!transfer)} onClick={() => setTransfer(false)}>
                  Prenota subito
                </button>
                <button className={chip(transfer)} onClick={() => setTransfer(true)}>
                  Chiedi il bonifico
                </button>
              </div>
              {transfer && (
                <div className="mt-3">
                  <TransferFields
                    value={transferValue}
                    reason={transferReason(mode, person.name, person.surname)}
                    onChange={setTransferEdit}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}

      {occurrences.length > 0 && (
        <div>
          <p className="text-sm text-stone-600 mb-1">
            {occurrences.length === 1 ? "Seduta" : "Sedute"} da {instant ? "fissare" : moving ? "spostare" : "proporre"}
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
            Prima di spostarlo ti mostro l'email per avvisare la persona: fino ad allora non cambia nulla.
          </p>
        )
      ) : instant ? (
        <p className="text-xs text-stone-600">
          {transfer
            ? "L'appuntamento va in «In attesa di bonifico»: lo confermi quando arriva il bonifico."
            : "L'appuntamento viene creato già confermato."}{" "}
          {contactEmail
            ? `${transfer ? "Le coordinate" : "La conferma"} per email ${transfer ? "partono" : "parte"} subito, a ${contactEmail}.`
            : "Senza email il paziente non riceve nulla: avvisalo tu."}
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
          ) : instant ? (
            contactEmail ? (transfer ? "Crea e invia le coordinate" : "Crea e invia la prenotazione") : "Crea l'appuntamento"
          ) : moving ? (
            onMove ? "Continua" : "Sposta qui"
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

