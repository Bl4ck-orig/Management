/**
 * Calendar days as plain "yyyy-mm-dd" strings – no time, no time zone. All arithmetic runs on day numbers
 * (days since 01.01.1970), so daylight saving time can never shift a day.
 *
 * The user wants numbers, never month names: days are shown as "30.11.2026", months as "11.2026".
 */
export type Day = string;

const MS_PER_DAY = 86_400_000;
export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export function toDay(year: number, month: number, day: number): Day {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function parts(day: Day): { year: number; month: number; day: number } {
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)), day: Number(day.slice(8, 10)) };
}

export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const p = parts(value);
  return p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= daysInMonth(p.year, p.month);
}

export function dayNumber(day: Day): number {
  const p = parts(day);
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / MS_PER_DAY);
}

export function fromDayNumber(n: number): Day {
  const d = new Date(n * MS_PER_DAY);
  return toDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export const addDays = (day: Day, n: number): Day => fromDayNumber(dayNumber(day) + n);

/** The local calendar day of `date` (the device's time zone). */
export function dayOf(date = new Date()): Day {
  return toDay(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Day `day` of the month, or its last day if the month is shorter (31 → 30.04., 29.02. → 28.02.). */
export function clampedDay(year: number, month: number, day: number): Day {
  return toDay(year, month, Math.min(day, daysInMonth(year, month)));
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(day: Day): number {
  return ((((dayNumber(day) + 3) % 7) + 7) % 7) + 1; // 01.01.1970 was a Thursday
}

export const mondayOf = (day: Day): Day => addDays(day, 1 - isoWeekday(day));

/** ISO calendar week (KW): weeks start on Monday, week 1 contains the first Thursday of the year. */
export function isoWeek(day: Day): number {
  const thursday = addDays(day, 4 - isoWeekday(day));
  const firstOfYear = toDay(parts(thursday).year, 1, 1);
  return Math.floor((dayNumber(thursday) - dayNumber(firstOfYear)) / 7) + 1;
}

export interface Month {
  year: number;
  month: number;
}

export const monthOf = (day: Day): Month => ({ year: parts(day).year, month: parts(day).month });

export function addMonths(m: Month, n: number): Month {
  const total = m.year * 12 + (m.month - 1) + n;
  return { year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1 };
}

export const sameMonth = (a: Month, b: Month) => a.year === b.year && a.month === b.month;

/** "11.2026" */
export const formatMonth = (m: Month) => `${pad(m.month)}.${m.year}`;

/** "30.11.2026" */
export function formatDay(day: Day): string {
  const p = parts(day);
  return `${pad(p.day)}.${pad(p.month)}.${p.year}`;
}

/** "Mo 30.11.2026" */
export const formatDayLong = (day: Day) => `${WEEKDAYS[isoWeekday(day) - 1]} ${formatDay(day)}`;

/** "heute fällig" → "heute fällig · 14:00" when there is a time of day. */
export const withTime = (text: string, time: string | null | undefined): string => (time ? `${text} · ${time}` : text);

/** "30.11." */
export function formatDayShort(day: Day): string {
  const p = parts(day);
  return `${pad(p.day)}.${pad(p.month)}.`;
}

/** The 6 weeks (Monday to Sunday) shown for a month – always 6 rows, so the layout doesn't jump. */
export function monthGrid(m: Month): Day[] {
  const first = mondayOf(toDay(m.year, m.month, 1));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/**
 * Reads what someone typed: "3.12.2026", "03.12.26", "3122026", "03122026" or – with `withoutYear` – "3.12."
 * (then `year` is null). Returns null for anything that isn't a real date.
 */
export function parseDayInput(text: string, fallbackYear: number): { day: Day; yearGiven: boolean } | null {
  const trimmed = text.trim();
  let d: number, m: number, y: number | null;
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(trimmed);
  const digits = /^(\d{2})(\d{2})(\d{2}|\d{4})?$/.exec(trimmed);
  const match = dotted ?? digits;
  if (!match) return null;
  d = Number(match[1]);
  m = Number(match[2]);
  y = match[3] ? Number(match[3]) : null;
  if (y !== null && y < 100) y += 2000;
  const year = y ?? fallbackYear;
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(year, m) || year < 1900 || year > 2200) return null;
  return { day: toDay(year, m, d), yearGiven: y !== null };
}

/** "14:05" → minutes since midnight (null if not a time). */
export function parseTime(text: string | null | undefined): number | null {
  const match = text ? /^(\d{1,2}):(\d{2})$/.exec(text.trim()) : null;
  if (!match) return null;
  const h = Number(match[1]);
  const min = Number(match[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}
