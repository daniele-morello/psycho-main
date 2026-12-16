import { ALL_HOLIDAY_CODES, closedHoliday } from "../../supabase/functions/_shared/holidays";
import { zonedToUtc } from "../../supabase/functions/_shared/slots";

// Giorni e ore italiane, indipendenti dal fuso del computer.

export const TZ = "Europe/Rome";
export const DAY = 86_400_000;
export const WEEKDAYS = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

export type YMD = { y: number; m: number; d: number };

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function rome(ms: number) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, minutes: +p.hour * 60 + +p.minute };
}
export const addDays = ({ y, m, d }: YMD, n: number): YMD => {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
export const weekdayOf = ({ y, m, d }: YMD) => ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
// Sfondo del giorno nei calendari: rosso appena accennato per domeniche e festività
// nazionali (anche se lo studio lavora), giallo per i sabati.
export const dayTint = (day: YMD) =>
  weekdayOf(day) === 7 || closedHoliday(day.y, day.m, day.d, ALL_HOLIDAY_CODES, null)
    ? "bg-red-50/70"
    : weekdayOf(day) === 6
      ? "bg-yellow-50/70"
      : "";
export const mondayOf = (day: YMD) => addDays(day, 1 - weekdayOf(day));
export const sameDay = (a: YMD, b: YMD) => a.y === b.y && a.m === b.m && a.d === b.d;
export const pad = (n: number) => String(n).padStart(2, "0");
export const ymdText = ({ y, m, d }: YMD) => `${y}-${pad(m)}-${pad(d)}`;
export const parseYmd = (s: string): YMD | null => {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return r ? { y: +r[1], m: +r[2], d: +r[3] } : null;
};
export const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
export const dayStart = (day: YMD) => zonedToUtc(day.y, day.m, day.d, 0, TZ);
export const monthFmt = new Intl.DateTimeFormat("it-IT", { timeZone: TZ, month: "long", year: "numeric" });
