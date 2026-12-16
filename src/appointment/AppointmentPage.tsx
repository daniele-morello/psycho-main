import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { CalendarClock, CheckCircle2, Loader2 } from "lucide-react";
import type { Appointment, AppointmentApi } from "@/appointment/api";

// Pagina aperta dai pulsanti «Modifica» e «Annulla» dell'email. Nulla cambia finché
// il paziente non conferma qui. «Modifica» manda solo una richiesta: il nuovo orario
// vale quando la professionista lo accetta. «Annulla» ha effetto subito.

export type View = "move" | "cancel";

const TZ = "Europe/Rome";
const EMAIL = "info@jerardaceglia.it";
const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("it-IT", { timeZone: TZ, ...options });
const whenFmt = fmt({ weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const dayFmt = fmt({ weekday: "long", day: "numeric", month: "long" });
const timeFmt = fmt({ hour: "2-digit", minute: "2-digit" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
const when = (iso: string) => whenFmt.format(new Date(iso));
const hoursText = (h: number) => (h === 1 ? "1 ora" : `${h} ore`);

const DAYS_SHOWN = 6;

const ERRORS: Record<string, string> = {
  slot_taken: "Questo orario è appena stato occupato. Scegline un altro.",
  too_late: "Il tempo per modificare o annullare da qui è scaduto.",
  wrong_status: "L'appuntamento nel frattempo è cambiato: qui sopra trovi la situazione aggiornata.",
  rate_limited: "Hai fatto molti cambi in poco tempo. Riprova tra un'ora.",
};
const UNAVAILABLE = "In questo momento non riesco a completare l'operazione. Riprova tra poco.";

const primary =
  "inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-sage-700 text-white hover:bg-sage-800 disabled:opacity-60";
const secondary = "inline-flex items-center justify-center px-5 py-2.5 rounded-full border border-stone-300 bg-white hover:border-sage-400 disabled:opacity-60";

const Contact = () => (
  <a href={`mailto:${EMAIL}`} className="text-sage-700 underline underline-offset-2">
    {EMAIL}
  </a>
);

export default function AppointmentPage({ api, first }: { api: AppointmentApi | null; first: View }) {
  const [data, setData] = useState<Appointment | null>(null);
  const [failure, setFailure] = useState(api ? "" : "not_found");
  const [view, setView] = useState<View>(first);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slotsError, setSlotsError] = useState(false);
  const [days, setDays] = useState(DAYS_SHOWN);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<View | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    setFailure("");
    try {
      setData(await api.get());
    } catch (e) {
      setFailure((e as Error).message);
    }
  }, [api]);

  const loadSlots = useCallback(async () => {
    if (!api) return;
    setSlots(null);
    setSlotsError(false);
    setChosen(null);
    try {
      setSlots(await api.slots());
    } catch {
      setSlotsError(true);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const wantSlots = !!data?.can_change && view === "move" && !done;
  useEffect(() => {
    if (wantSlots) void loadSlots();
  }, [wantSlots, loadSlots]);

  const byDay = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of slots ?? []) {
      const key = dayKey.format(new Date(s));
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.values()];
  }, [slots]);

  const run = async (kind: View, action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      if (kind === "move") setData((d) => (d && chosen ? { ...d, requested_to: chosen } : d));
      setDone(kind);
    } catch (e) {
      const code = (e as Error).message;
      setError(ERRORS[code] ?? UNAVAILABLE);
      if (code === "slot_taken") void loadSlots();
      if (code === "too_late" || code === "wrong_status") await load();
    }
    setBusy(false);
  };

  const modeText = data?.mode === "online" ? "online" : "in presenza";

  const body = (): ReactNode => {
    if (failure && !done) {
      return failure === "not_found" || failure === "invalid" ? (
        <>
          <h2 className="text-lg font-medium">Link non valido</h2>
          <p>
            Non trovo l'appuntamento. Apri di nuovo il pulsante dall'ultima email che hai ricevuto, oppure scrivi a <Contact />.
          </p>
        </>
      ) : (
        <>
          <p role="alert">{UNAVAILABLE}</p>
          <button className={primary} onClick={() => void load()}>
            Riprova
          </button>
        </>
      );
    }
    if (!data) {
      return (
        <p className="flex justify-center py-8" role="status" aria-label="Caricamento">
          <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
        </p>
      );
    }

    const details = (
      <div className="flex gap-3 rounded-xl bg-sage-50 border border-sage-200 p-4">
        <CalendarClock className="w-5 h-5 shrink-0 text-sage-700 mt-0.5" aria-hidden />
        <p>
          <span className="block font-medium first-letter:uppercase">{when(data.starts_at)}</span>
          <span className="text-stone-600">Seduta {modeText}</span>
        </p>
      </div>
    );

    if (done) {
      return (
        <>
          <h2 role="status" className="text-lg font-medium flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-sage-700" aria-hidden />
            {done === "move" ? "Richiesta inviata" : "Appuntamento annullato"}
          </h2>
          {done === "move" ? (
            <>
              <p>
                Hai chiesto di spostare l'appuntamento a{" "}
                <strong className="font-medium">{data.requested_to && when(data.requested_to)}</strong>.
              </p>
              <p>
                Il cambio non è ancora confermato: riceverai un'email con la risposta della dottoressa. Fino ad allora resta valido
                l'orario attuale:
              </p>
              {details}
            </>
          ) : (
            <>
              <p>L'appuntamento di {when(data.starts_at)} è annullato.</p>
              <p>Riceverai a breve un'email di conferma.</p>
            </>
          )}
        </>
      );
    }

    if (["cancelled", "declined", "expired"].includes(data.status)) {
      return (
        <>
          <h2 className="text-lg font-medium">Appuntamento non più attivo</h2>
          <p>
            L'appuntamento di {when(data.starts_at)} {data.status === "expired" ? "è scaduto" : "è stato annullato"}. Per fissarne un
            altro scrivi a <Contact />.
          </p>
        </>
      );
    }

    if (!data.can_change) {
      return (
        <>
          {details}
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <p>
            {Date.parse(data.starts_at) <= Date.now()
              ? "Questo appuntamento è già passato."
              : Date.parse(data.limit) <= Date.now()
                ? `Si può modificare o annullare da qui fino a ${hoursText(data.hours)} prima della seduta, e questo termine è passato.`
                : "Questo appuntamento non si può cambiare da qui."}{" "}
            Per qualsiasi necessità scrivi a <Contact />.
          </p>
        </>
      );
    }

    return (
      <>
        {details}
        {data.requested_to && (
          <p className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
            Hai chiesto di spostarlo a <strong className="font-medium">{when(data.requested_to)}</strong>. La richiesta aspetta la
            conferma della dottoressa. Se ora scegli un altro orario, sostituisce quello già chiesto.
          </p>
        )}
        <div className="grid grid-cols-2 gap-1 rounded-full bg-stone-100 p-1" role="group" aria-label="Cosa vuoi fare">
          {(["move", "cancel"] as const).map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              disabled={busy}
              onClick={() => {
                setView(v);
                setError("");
              }}
              className={"px-3 py-2 rounded-full " + (view === v ? "bg-white shadow-sm font-medium" : "text-stone-600")}
            >
              {v === "move" ? "Modifica" : "Annulla"}
            </button>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        {view === "cancel" ? cancelView(data) : moveView()}
        <p className="text-sm text-stone-600">
          Puoi chiedere un cambio o annullare fino a {when(data.limit)}
          {data.hours > 0 && <>, cioè {hoursText(data.hours)} prima della seduta</>}.
        </p>
      </>
    );
  };

  const cancelView = (d: Appointment) => (
    <div className="space-y-3">
      <p>Vuoi annullare questo appuntamento? L'orario tornerà libero.</p>
      {d.status === "paid" && <p>Hai già pagato: riceverai il rimborso completo.</p>}
      {d.status === "awaiting_payment" && (
        <p>Non dovrai più effettuare il bonifico. Se lo hai già fatto, riceverai il rimborso completo.</p>
      )}
      <button
        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-red-700 text-white hover:bg-red-800 disabled:opacity-60"
        disabled={busy}
        onClick={() => api && void run("cancel", () => api.cancel())}
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Sì, annulla l'appuntamento
      </button>
    </div>
  );

  const moveView = () => {
    if (slotsError) {
      return (
        <div className="space-y-3">
          <p role="alert">
            Non riesco a leggere gli orari liberi. Riprova, oppure scrivi a <Contact />.
          </p>
          <button className={secondary} onClick={() => void loadSlots()}>
            Riprova
          </button>
        </div>
      );
    }
    if (!slots) {
      return (
        <p className="flex items-center gap-2 text-stone-600" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> Cerco gli orari liberi…
        </p>
      );
    }
    if (!slots.length) {
      return (
        <p>
          Al momento non ci sono altri orari liberi. Scrivi a <Contact /> per trovarne uno insieme.
        </p>
      );
    }
    return (
      <div className="space-y-4">
        <p>Scegli il nuovo orario. Il cambio vale solo dopo la conferma della dottoressa.</p>
        {byDay.slice(0, days).map((list) => (
          <fieldset key={list[0]} disabled={busy}>
            <legend className="text-sm font-medium mb-2 first-letter:uppercase">{dayFmt.format(new Date(list[0]))}</legend>
            <div className="flex flex-wrap gap-2">
              {list.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={chosen === s}
                  onClick={() => {
                    setChosen(s);
                    setError("");
                  }}
                  className={
                    "px-4 py-2 rounded-full border " +
                    (chosen === s ? "bg-sage-700 border-sage-700 text-white" : "bg-white border-stone-300 hover:border-sage-400")
                  }
                >
                  {timeFmt.format(new Date(s))}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
        {byDay.length > days && (
          <button className="text-sm text-sage-700 underline underline-offset-2" onClick={() => setDays(days + DAYS_SHOWN)}>
            Mostra altri giorni
          </button>
        )}
        {chosen && (
          <div className="sticky bottom-3 rounded-xl border border-sage-300 bg-white p-4 shadow-lg space-y-3">
            <p>
              Orario richiesto: <strong className="font-medium">{when(chosen)}</strong>
            </p>
            <button className={primary + " w-full"} disabled={busy} onClick={() => api && void run("move", () => api.move(chosen))}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Chiedi questo orario
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen px-4 py-8 sm:py-12">
      <main className="max-w-xl mx-auto bg-white rounded-2xl border border-clay-200 overflow-clip">
        <header className="bg-sage-700 text-center px-6 py-8">
          <h1 className="text-2xl text-sage-50">Il tuo appuntamento</h1>
          <p className="text-sm text-sage-300 mt-1">Dr.ssa Jerarda Damaris Ceglia</p>
        </header>
        <div className="p-6 sm:p-8 space-y-5">{body()}</div>
      </main>
      <p className="max-w-xl mx-auto mt-4 px-2 text-xs text-stone-600 text-center">
        Il link è personale, non inoltrarlo: chi lo ha può cambiare l'appuntamento. Questa pagina non usa cookie.{" "}
        <a href="/informativa-privacy.html" className="underline underline-offset-2">
          Informativa privacy
        </a>
      </p>
    </div>
  );
}
