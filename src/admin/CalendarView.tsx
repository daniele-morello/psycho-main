import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import { isTentative, type CalendarData, type RequestsApi } from "@/admin/api";
import { addDays, DAY, dayStart, dayTint, hhmm, mondayOf, monthFmt, rome, sameDay, TZ, WEEKDAYS, ymdText, type YMD } from "@/admin/dates";
import { patientStyle, usePatientColors } from "@/admin/patientColors";
import PatientDot from "@/admin/PatientDot";
import WeekGrid from "@/admin/WeekGrid";

// Schermata iniziale: tutti gli appuntamenti per giorno, settimana, 15 giorni, mese o anno.

// Settimana e 15 giorni partono dal giorno scelto: all'apertura, oggi.
const FORTNIGHT = 15;

type View = "day" | "week" | "fortnight" | "month" | "year";
const VIEWS: { value: View; label: string }[] = [
  { value: "day", label: "Giorno" },
  { value: "week", label: "Settimana" },
  { value: "fortnight", label: "15 giorni" },
  { value: "month", label: "Mese" },
  { value: "year", label: "Anno" },
];

// Si ricorda solo quale visualizzazione è stata scelta, su questo dispositivo.
const VIEW_KEY = "admin-calendar-view";
function savedView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return VIEWS.some((x) => x.value === v) ? (v as View) : "week";
  } catch {
    return "week";
  }
}

const dayTitle = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const monthName = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, month: "long" });
const noon = (day: YMD) => new Date(dayStart(day) + DAY / 2);
const monthStart = (y: number, m: number): YMD => addDays({ y, m, d: 1 }, 0);

// Settimane intere che coprono il mese.
function monthDays(first: YMD): YMD[] {
  const start = mondayOf(first);
  const next = addDays({ y: first.y, m: first.m + 1, d: 1 }, 0);
  const length = Math.round((dayStart(next) - dayStart(start)) / DAY);
  return Array.from({ length: Math.ceil(length / 7) * 7 }, (_, i) => addDays(start, i));
}

type Entry = CalendarData["bookings"][number];

export default function CalendarView({
  api,
  onOpen,
  onNew,
}: {
  api: RequestsApi;
  onOpen: (id: string) => void;
  onNew: (ms?: number) => void;
}) {
  const [view, setView] = useState<View>(savedView);
  const [day, setDay] = useState<YMD>(() => {
    const { y, m, d } = rome(Date.now());
    return { y, m, d };
  });
  const [data, setData] = useState<{ key: string; calendar: CalendarData } | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);

  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* senza memoria del browser si riparte dalla settimana */
    }
  };

  const days = useMemo<YMD[]>(() => {
    if (view === "day") return [day];
    if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(day, i));
    if (view === "fortnight") return Array.from({ length: FORTNIGHT }, (_, i) => addDays(day, i));
    if (view === "month") return monthDays({ ...day, d: 1 });
    return [{ y: day.y, m: 1, d: 1 }, { y: day.y, m: 12, d: 31 }];
  }, [view, day]);

  const from = dayStart(days[0]);
  const to = dayStart(addDays(days[days.length - 1], 1));
  const key = `${view === "year" ? "year" : "days"}-${from}-${to}`;

  useEffect(() => {
    let alive = true;
    setError("");
    // Per l'anno bastano gli appuntamenti: gli impegni di Google non servono.
    const request =
      view === "year" ? api.bookingsBetween(new Date(from).toISOString(), new Date(to).toISOString()).then(onlyBookings)
      : api.calendar(new Date(from).toISOString(), new Date(to).toISOString());
    request
      .then((calendar) => alive && setData({ key, calendar }))
      .catch(() => alive && setError("Non riesco a leggere il calendario. Riprova tra poco."));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, reload]);

  // Al ritorno sulla pagina si rilegge.
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && setReload((n) => n + 1);
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const current = data?.key === key ? data.calendar : null;

  // Sul telefono la settimana è più larga dello schermo: si parte da oggi.
  useEffect(() => {
    const column = gridRef.current?.querySelector<HTMLElement>("[data-today]");
    const scroller = column?.parentElement?.parentElement;
    if (column && scroller) scroller.scrollLeft += column.getBoundingClientRect().left - scroller.getBoundingClientRect().left - 56;
  }, [key, current === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = useCallback(
    (n: number) =>
      setDay((d) =>
        view === "day" ? addDays(d, n)
        : view === "week" ? addDays(d, 7 * n)
        : view === "fortnight" ? addDays(d, FORTNIGHT * n)
        : view === "month" ? monthStart(d.y, d.m + n)
        : { y: d.y + n, m: 1, d: 1 },
      ),
    [view],
  );

  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const b of [...(current?.bookings ?? [])].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
      const k = ymdText(rome(Date.parse(b.start)));
      map.set(k, [...(map.get(k) ?? []), b]);
    }
    return map;
  }, [current]);

  const today = rome(Date.now());
  const openDay = (d: YMD) => {
    setDay(d);
    changeView("day");
  };
  const title =
    view === "day" ? dayTitle.format(noon(day))
    : view === "week" || view === "fortnight" ? `${shortDay.format(noon(days[0]))} – ${shortDay.format(noon(days[days.length - 1]))}`
    : view === "month" ? monthFmt.format(noon({ ...day, d: 1 }))
    : String(day.y);
  const names = { day: ["Giorno precedente", "Giorno successivo"], week: ["Settimana precedente", "Settimana successiva"], fortnight: ["15 giorni precedenti", "15 giorni successivi"], month: ["Mese precedente", "Mese successivo"], year: ["Anno precedente", "Anno successivo"] }[view];
  const iconButton = "p-2 rounded-full text-stone-600 hover:bg-stone-200";

  return (
    <main className="max-w-6xl mx-auto px-2 sm:px-4 py-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setDay({ y: today.y, m: today.m, d: today.d })}
          className="px-3 py-1.5 rounded-full text-sm border bg-white border-stone-300 hover:border-sage-400"
        >
          Oggi
        </button>
        <div className="flex">
          <button onClick={() => step(-1)} className={iconButton} aria-label={names[0]}>
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button onClick={() => step(1)} className={iconButton} aria-label={names[1]}>
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
        <h2 className="font-medium text-sm sm:text-lg first-letter:uppercase flex-1 min-w-0">{title}</h2>
        <button onClick={() => setReload((n) => n + 1)} className={iconButton} aria-label="Aggiorna" title="Aggiorna">
          <RefreshCw className="w-4 h-4" />
        </button>
        <div className="flex w-full sm:w-auto rounded-full border border-stone-300 bg-white p-0.5" role="group" aria-label="Visualizzazione">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              onClick={() => changeView(v.value)}
              aria-pressed={view === v.value}
              className={
                "flex-auto px-1.5 sm:px-3 py-1.5 rounded-full text-[13px] sm:text-sm whitespace-nowrap " +
                (view === v.value ? "bg-sage-700 text-white" : "text-stone-700 hover:bg-stone-100")
              }
            >
              {v.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => onNew()}
          className="w-full sm:w-auto px-4 py-2 rounded-full text-sm bg-sage-700 text-white hover:bg-sage-800 inline-flex items-center justify-center gap-1"
        >
          <CalendarPlus className="w-4 h-4" /> Nuovo appuntamento
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
          {error}
        </p>
      )}

      <div ref={gridRef} className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        {!current ? (
          !error && (
            <div className="flex justify-center py-24">
              <Loader2 className="w-6 h-6 animate-spin text-sage-600" />
            </div>
          )
        ) : view === "day" || view === "week" || view === "fortnight" ? (
          <WeekGrid
            days={days}
            data={current}
            onBooking={onOpen}
            onPick={(ms) => {
              if (ms > Date.now()) onNew(ms);
            }}
          />
        ) : view === "month" ? (
          <MonthGrid days={days} month={day.m} today={today} byDay={byDay} onOpen={onOpen} onDay={openDay} />
        ) : (
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-6 p-4">
            {Array.from({ length: 12 }, (_, i) => (
              <MiniMonth
                key={i}
                first={{ y: day.y, m: i + 1, d: 1 }}
                today={today}
                byDay={byDay}
                onDay={openDay}
                onMonth={() => {
                  setDay({ y: day.y, m: i + 1, d: 1 });
                  changeView("month");
                }}
              />
            ))}
          </div>
        )}
      </div>
      {(view === "day" || view === "week" || view === "fortnight") && (
        <p className="text-xs text-stone-500">
          Clicca un appuntamento per aprirlo, oppure un orario per crearne uno nuovo.
        </p>
      )}
    </main>
  );
}

const onlyBookings = (bookings: Entry[]): CalendarData => ({
  google: "ok",
  busy: [],
  settings: { session_minutes: 50, buffer_minutes: 0, timezone: TZ, closed_holidays: [], patron_day: null },
  hours: [],
  blocks: [],
  bookings,
});

const countText = (n: number) => (n === 1 ? "1 appuntamento" : `${n} appuntamenti`);

function MonthGrid({
  days,
  month,
  today,
  byDay,
  onOpen,
  onDay,
}: {
  days: YMD[];
  month: number;
  today: YMD;
  byDay: Map<string, Entry[]>;
  onOpen: (id: string) => void;
  onDay: (d: YMD) => void;
}) {
  const colorOf = usePatientColors();
  return (
    <div className="grid grid-cols-7">
      {WEEKDAYS.map((w) => (
        <div key={w} className="text-center text-xs text-stone-500 py-2 border-b border-stone-200">
          {w}
        </div>
      ))}
      {days.map((d) => {
        const list = byDay.get(ymdText(d)) ?? [];
        return (
          <div
            key={ymdText(d)}
            onClick={() => onDay(d)}
            className={"min-w-0 min-h-16 sm:min-h-28 border-b border-r border-stone-100 p-0.5 sm:p-1 cursor-pointer hover:bg-stone-100 " + (d.m === month ? dayTint(d) : (dayTint(d) || "bg-stone-50/70") + " text-stone-400")}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDay(d);
              }}
              aria-label={`${shortDay.format(noon(d))}${list.length ? `, ${countText(list.length)}` : ""}`}
              className={"mx-auto block w-7 h-7 rounded-full text-xs " + (sameDay(d, today) ? "bg-sage-700 text-white" : "")}
            >
              {d.d}
            </button>
            {/* Sul telefono solo il numero: i nomi non ci starebbero. */}
            {list.length > 0 && (
              <span className="sm:hidden mx-auto mt-0.5 block w-fit min-w-5 rounded-full bg-clay-200 text-clay-900 text-[11px] px-1.5 text-center">
                {list.length}
              </span>
            )}
            <div className="hidden sm:block space-y-0.5 mt-0.5">
              {list.slice(0, 3).map((b) => (
                <button
                  key={b.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(b.id);
                  }}
                  title={b.name}
                  className="block w-full truncate rounded px-1 py-0.5 text-left text-[11px] hover:brightness-95"
                  style={patientStyle(colorOf(b.name), isTentative(b.status))}
                >
                  <span className="hidden sm:inline">
                    <PatientDot name={b.name} inside={isTentative(b.status) ? "tentative" : "solid"} />
                  </span>
                  {hhmm(rome(Date.parse(b.start)).minutes)} {b.name}
                </button>
              ))}
              {list.length > 3 && <span className="block text-[11px] text-stone-500 px-1">altri {list.length - 3}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MiniMonth({
  first,
  today,
  byDay,
  onDay,
  onMonth,
}: {
  first: YMD;
  today: YMD;
  byDay: Map<string, Entry[]>;
  onDay: (d: YMD) => void;
  onMonth: () => void;
}) {
  return (
    <div>
      <button onClick={onMonth} className="text-sm font-medium first-letter:uppercase hover:underline underline-offset-2 mb-1">
        {monthName.format(noon(first))}
      </button>
      <div className="grid grid-cols-7 text-center text-[11px]">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-stone-400 py-0.5">
            {w[0]}
          </span>
        ))}
        {monthDays(first).map((d) => {
          if (d.m !== first.m) return <span key={ymdText(d)} />;
          const n = byDay.get(ymdText(d))?.length ?? 0;
          return (
            <button
              key={ymdText(d)}
              onClick={() => onDay(d)}
              title={n ? countText(n) : undefined}
              aria-label={`${shortDay.format(noon(d))}${n ? `, ${countText(n)}` : ""}`}
              className={
                "h-7 rounded-full hover:bg-stone-100 " +
                (n ? "bg-clay-200 text-clay-900 font-medium " : dayTint(d) + " ") +
                (sameDay(d, today) ? "ring-2 ring-sage-600" : "")
              }
            >
              {d.d}
            </button>
          );
        })}
      </div>
    </div>
  );
}
