import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { isTentative, type BookingStatus, type CalendarData } from "@/admin/api";
import { addDays, dayStart, hhmm, pad, rome, sameDay, toMin, TZ, WEEKDAYS, weekdayOf, ymdText, type YMD } from "@/admin/dates";
import { patientColors, patientStyle } from "@/admin/patientColors";
import { computeSlots, zonedToUtc } from "../../supabase/functions/_shared/slots";
import { closedHoliday } from "../../supabase/functions/_shared/holidays";

// Griglia oraria di uno o più giorni: fasce libere, impegni del Google Calendar
// (solo "Occupato", senza titolo), periodi bloccati e appuntamenti con il nome.
// Usata dal calendario iniziale e quando si fissa o si sposta una seduta.

const ROW = 22; // altezza di mezz'ora, in pixel
const SNAP = 15; // minuti: passo del trascinamento

const STATUS_TITLE: Partial<Record<BookingStatus, string>> = {
  proposed: "Proposta, da confermare",
  pending: "Richiesta da confermare",
  awaiting_payment: "In attesa di bonifico",
  confirmed: "Confermata",
  paid: "Confermata e pagata",
};

const monthShort = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, month: "short" });

type Drag = { dx: number; dy: number; ms: number };

export default function WeekGrid({
  days,
  data,
  selected = [],
  selectedLabel = "",
  movingId,
  onPick,
  onBooking,
}: {
  days: YMD[]; // consecutivi
  data: CalendarData;
  selected?: number[];
  selectedLabel?: string; // vuoto finché non si scrive il nome
  movingId?: string;
  onPick: (ms: number) => void;
  onBooking?: (id: string) => void; // assente: il clic sceglie lo stesso orario
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragEnd = useRef(0);

  // Se non ci stanno tutti i giorni, si parte da quello dell'orario scelto.
  useEffect(() => {
    const column = scroller.current?.querySelector("[data-selected]")?.closest<HTMLElement>("[data-day]");
    const box = scroller.current;
    if (column && box) box.scrollLeft += column.getBoundingClientRect().left - box.getBoundingClientRect().left - 56;
  }, []);

  const from = dayStart(days[0]);
  const to = dayStart(addDays(days[days.length - 1], 1));

  // Ore mostrate: almeno 8-20, allargate agli orari di lavoro e agli appuntamenti.
  let first = 8 * 60;
  let last = 20 * 60;
  const include = (start: number, end: number) => {
    first = Math.min(first, Math.floor(start / 60) * 60);
    last = Math.max(last, Math.ceil(end / 60) * 60);
  };
  for (const h of data.hours) include(toMin(h.start), toMin(h.end));
  for (const b of data.bookings) {
    const s = Date.parse(b.start);
    if (s < from || s >= to) continue;
    const start = rome(s).minutes;
    include(start, Math.min(24 * 60, start + (Date.parse(b.end) - s) / 60_000));
  }
  const height = ((last - first) / 30) * ROW;

  const free = useMemo(() => {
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
      maxDaysAhead: days.length - 1,
      hours: data.hours,
      unavailable,
      closedHolidays: data.settings.closed_holidays ?? [],
      patronDay: data.settings.patron_day,
    }).filter((s) => s > Date.now());
  }, [data, from, days.length, movingId]);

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
    if (Date.now() - dragEnd.current < 400) return; // clic generato dal rilascio
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const min = Math.min(last - 30, first + Math.floor(y / ROW) * 30);
    onPick(zonedToUtc(day.y, day.m, day.d, min, TZ));
  };

  // Trascinamento dell'orario scelto, con il mouse o con il dito. Finché non si
  // rilascia si sposta solo il riquadro; poi vale come un clic su quell'orario.
  const startDrag = (ms: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !scroller.current) return;
    e.preventDefault();
    const box = scroller.current;
    const block = e.currentTarget;
    const origin = block.parentElement!;
    const originTop = block.offsetTop;
    const grabY = e.clientY - block.getBoundingClientRect().top;
    const columns = [...box.querySelectorAll<HTMLElement>("[data-col]")];
    const session = data.settings.session_minutes;
    const pointer = e.pointerId;
    let target = ms;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      // Vicino ai bordi la settimana scorre, se non è tutta visibile (telefono).
      const view = box.getBoundingClientRect();
      if (ev.clientX > view.right - 28) box.scrollLeft += 14;
      else if (ev.clientX < view.left + 72) box.scrollLeft -= 14;
      const rects = columns.map((c) => c.getBoundingClientRect());
      let i = rects.findIndex((r) => ev.clientX < r.right);
      if (i < 0) i = rects.length - 1;
      const raw = first + ((ev.clientY - grabY - rects[i].top) / ROW) * 30;
      const min = Math.max(first, Math.min(last - session, Math.round(raw / SNAP) * SNAP));
      const day = days[i];
      target = zonedToUtc(day.y, day.m, day.d, min, TZ);
      setDrag({
        dx: rects[i].left - origin.getBoundingClientRect().left,
        dy: ((min - first) / 30) * ROW - originTop,
        ms: target,
      });
    };
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      setDrag(null);
      dragEnd.current = Date.now();
      if (ev.type === "pointerup" && target !== ms) onPick(target);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  // Due appuntamenti nello stesso orario si mostrano affiancati.
  const lane = (b: CalendarData["bookings"][number], i: number, list: CalendarData["bookings"]) => {
    const hit = (x: typeof b) => Date.parse(x.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(x.end);
    if (list.slice(0, i).some(hit)) return { left: "50%" };
    return list.slice(i + 1).some(hit) ? { right: "50%" } : {};
  };

  const colorOf = useMemo(() => patientColors(data.bookings.map((b) => b.name)), [data.bookings]);
  const sessionMs = data.settings.session_minutes * 60_000;
  const today = rome(Date.now());

  return (
    <>
      <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-2 text-[11px] text-stone-600 border-b border-stone-100">
        <Legend className="border border-dashed border-sage-500 bg-sage-50" text="Libero" />
        <Legend className="bg-stone-300" text="Occupato nel tuo calendario" />
        <Legend className="bg-stripes border border-stone-300" text="Bloccato" />
        <Legend className="bg-gradient-to-r from-sky-200 via-orange-200 to-fuchsia-200" text="Appuntamento, un colore per paziente" />
        <Legend className="border border-dashed border-stone-500" text="Chiaro e tratteggiato: da confermare" />
        {selected.length > 0 && <Legend className="bg-sage-700" text="Scelta: tienila premuta per spostarla" />}
      </div>
      {data.google !== "ok" && (
        <p className="px-3 py-2 text-xs text-clay-800 bg-clay-50">
          Il tuo Google Calendar non è leggibile in questo momento: gli impegni personali non sono mostrati.
        </p>
      )}
      <div ref={scroller} className="overflow-x-auto overflow-y-hidden">
        <div
          className="flex pb-2"
          style={{ minWidth: days.length > 1 ? 48 + days.length * (days.length > 7 ? 68 : 84) : undefined }}
        >
          <div className="w-12 shrink-0 pt-10 sticky left-0 z-20 bg-white">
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
            const isToday = sameDay(day, today);
            return (
              <div key={ymdText(day)} className="flex-1 min-w-0 border-l border-stone-100" data-day data-today={isToday || undefined}>
                <div
                  className={
                    "h-10 px-1 text-center text-xs leading-tight pt-1 " +
                    (isToday ? "text-sage-800 font-semibold bg-sage-50" : "text-stone-600")
                  }
                >
                  {WEEKDAYS[wd - 1]} {day.d}
                  {day.d === 1 && ` ${monthShort.format(new Date(dayStart(day)))}`}
                  {holiday && (
                    <span className="block text-[10px] text-clay-800 truncate" title={holiday}>
                      festivo
                    </span>
                  )}
                </div>
                <div data-col className="relative cursor-pointer" style={{ height }} onClick={pickAt(day)}>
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
                      const pos = place(
                        day,
                        zonedToUtc(day.y, day.m, day.d, toMin(h.start), TZ),
                        zonedToUtc(day.y, day.m, day.d, toMin(h.end), TZ),
                      );
                      return pos && <div key={`w${i}`} className="absolute inset-x-0 bg-sage-50/60" style={pos} />;
                    })}
                  {data.busy.map((b, i) => {
                    const pos = place(day, Date.parse(b.start), Date.parse(b.end));
                    return (
                      pos && (
                        <div
                          key={`g${i}`}
                          className="absolute inset-x-0.5 rounded bg-stone-300/90 text-[10px] text-stone-700 px-1 overflow-hidden"
                          style={pos}
                        >
                          Occupato
                        </div>
                      )
                    );
                  })}
                  {data.blocks.map((b, i) => {
                    const pos = place(day, Date.parse(b.start), Date.parse(b.end));
                    return (
                      pos && (
                        <div
                          key={`k${i}`}
                          className="absolute inset-x-0.5 rounded bg-stripes border border-stone-300 text-[10px] text-stone-700 px-1 overflow-hidden"
                          style={pos}
                        >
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
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onBooking) onBooking(b.id);
                              else onPick(Date.parse(b.start));
                            }}
                            className="absolute inset-x-0.5 rounded text-[10px] leading-tight px-1 py-0.5 text-left align-top break-words overflow-hidden hover:brightness-95"
                            style={{ ...patientStyle(colorOf(b.name), isTentative(b.status)), ...pos, ...lane(b, i, list) }}
                            title={`${b.name} · ${STATUS_TITLE[b.status] ?? ""}`}
                          >
                            {hhmm(rome(Date.parse(b.start)).minutes)} {b.name}
                          </button>
                        )
                      );
                    })}
                  {free
                    .filter((s) => sameDay(rome(s), day))
                    .map((s) => {
                      const pos = place(day, s, s + sessionMs);
                      return (
                        pos && (
                          <button
                            key={`f${s}`}
                            type="button"
                            aria-label={`Libero alle ${hhmm(rome(s).minutes)}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (Date.now() - dragEnd.current >= 400) onPick(s);
                            }}
                            className="absolute inset-x-0.5 rounded border border-dashed border-sage-500 bg-sage-50 hover:bg-sage-100 text-[10px] text-sage-800 px-1 text-left overflow-hidden"
                            style={pos}
                          >
                            {hhmm(rome(s).minutes)}
                          </button>
                        )
                      );
                    })}
                  {selected.map((s, i) => {
                    const pos = place(day, s, s + sessionMs);
                    // In una serie si trascina la prima: le altre la seguono.
                    const active = i === 0;
                    return (
                      pos && (
                        <div
                          key={`s${s}`}
                          data-selected={active || undefined}
                          onPointerDown={active ? startDrag(s) : undefined}
                          onClick={(e) => e.stopPropagation()}
                          className={
                            "absolute inset-x-0.5 rounded bg-sage-700 text-white text-[10px] leading-tight px-1 py-0.5 break-words overflow-hidden select-none " +
                            (active ? "touch-none " : "pointer-events-none ") +
                            (active && drag ? "z-10 shadow-lg opacity-90 cursor-grabbing" : "shadow cursor-grab")
                          }
                          style={{ ...pos, ...(active && drag && { transform: `translate(${drag.dx}px, ${drag.dy}px)` }) }}
                        >
                          {hhmm(rome(active && drag ? drag.ms : s).minutes)} {selectedLabel || <em>Nome Cognome</em>}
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
  );
}

function Legend({ className, text }: { className: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={"inline-block w-3 h-3 rounded-sm shrink-0 " + className} />
      {text}
    </span>
  );
}
