/**
 * Repeating appointments and tasks, Google-style. Mirrors server/Calendar/Recurrence.cs exactly
 * (both are tested against tests/recurrence-cases.json): the calendar shows what the server reminds of.
 */
import {
  addDays,
  clampedDay,
  dayNumber,
  daysInMonth,
  formatDay,
  formatDayShort,
  isoWeekday,
  mondayOf,
  parts,
  toDay,
  WEEKDAYS,
  type Day,
} from './dates';

export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Recurrence {
  freq: Freq;
  /** Every N periods. Quarterly = monthly with interval 3. */
  interval: number;
  /** Weekly: ISO weekdays 1 = Monday … 7 = Sunday (missing = the first date's weekday). */
  weekdays?: number[] | null;
  /** Monthly: day of the month (missing = the first date's day; shorter months use their last day). */
  monthDay?: number | null;
  /** Monthly on a weekday: 1–4 or -1 (last), with nthWeekday. */
  nth?: number | null;
  nthWeekday?: number | null;
  /** Last possible day (inclusive). */
  until?: Day | null;
  /** Occurrences in total, counted from the first date (skipped ones included). */
  count?: number | null;
}

function firstOfMonth(start: Day, months: number): { year: number; month: number } {
  const p = parts(start);
  const total = p.year * 12 + (p.month - 1) + months;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function nthWeekdayOf(year: number, month: number, nth: number, weekday: number): Day {
  if (nth > 0) {
    const first = toDay(year, month, 1);
    return addDays(first, ((weekday - isoWeekday(first) + 7) % 7) + 7 * (nth - 1));
  }
  const last = toDay(year, month, daysInMonth(year, month));
  return addDays(last, -((isoWeekday(last) - weekday + 7) % 7));
}

function periodStart(start: Day, rule: Recurrence, interval: number, period: number): Day | null {
  const steps = period * interval;
  let result: Day;
  switch (rule.freq) {
    case 'daily':
      result = addDays(start, steps);
      break;
    case 'weekly':
      result = addDays(mondayOf(start), steps * 7);
      break;
    case 'monthly': {
      const m = firstOfMonth(start, steps);
      result = toDay(m.year, m.month, 1);
      break;
    }
    default:
      result = toDay(parts(start).year + steps, 1, 1);
  }
  return parts(result).year > 9999 ? null : result;
}

function datesInPeriod(start: Day, rule: Recurrence, interval: number, period: number): Day[] {
  const steps = period * interval;
  switch (rule.freq) {
    case 'daily':
      return [addDays(start, steps)];
    case 'weekly': {
      const week = addDays(mondayOf(start), steps * 7);
      const weekdays = rule.weekdays?.length ? rule.weekdays : [isoWeekday(start)];
      return weekdays.map((weekday) => addDays(week, weekday - 1));
    }
    case 'monthly': {
      const m = firstOfMonth(start, steps);
      return [
        rule.nth && rule.nthWeekday
          ? nthWeekdayOf(m.year, m.month, rule.nth, rule.nthWeekday)
          : clampedDay(m.year, m.month, rule.monthDay ?? parts(start).day),
      ];
    }
    default: {
      const p = parts(start);
      return [clampedDay(p.year + steps, p.month, p.day)];
    }
  }
}

function firstPeriod(start: Day, rule: Recurrence, interval: number, from: Day): number {
  if (from <= start) return 0;
  const s = parts(start);
  const f = parts(from);
  let elapsed: number;
  switch (rule.freq) {
    case 'daily':
      elapsed = dayNumber(from) - dayNumber(start);
      break;
    case 'weekly':
      elapsed = (dayNumber(mondayOf(from)) - dayNumber(mondayOf(start))) / 7;
      break;
    case 'monthly':
      elapsed = (f.year - s.year) * 12 + f.month - s.month;
      break;
    default:
      elapsed = f.year - s.year;
  }
  return Math.max(0, Math.floor(elapsed / interval));
}

/** All days in [from, to] on which something starting at `start` takes place, in order. */
export function occurrences(
  start: Day,
  rule: Recurrence | null | undefined,
  from: Day,
  to: Day,
  skipped?: ReadonlySet<Day>,
): Day[] {
  if (to < from) return [];
  if (!rule) return start >= from && start <= to && !skipped?.has(start) ? [start] : [];

  const interval = Math.max(1, rule.interval || 1);
  const last = rule.until && rule.until < to ? rule.until : to;
  if (last < start) return [];

  const counting = (rule.count ?? 0) > 0;
  const result: Day[] = [];
  let produced = 0;
  for (let period = counting ? 0 : firstPeriod(start, rule, interval, from); ; period++) {
    const begin = periodStart(start, rule, interval, period);
    if (begin === null || begin > last) return result;
    for (const date of datesInPeriod(start, rule, interval, period)) {
      if (date < start) continue;
      if (counting && ++produced > rule.count!) return result;
      if (date > last) return result;
      if (date >= from && !skipped?.has(date)) result.push(date);
    }
  }
}

/** The first occurrence on or after `after` (null if the series is over). */
export function nextOccurrence(start: Day, rule: Recurrence | null | undefined, after: Day, skipped?: ReadonlySet<Day>): Day | null {
  if (!rule) return start >= after && !skipped?.has(start) ? start : null;
  // Look a year ahead at a time – rare rules (yearly, every 5 years) need a few rounds.
  for (let from = after, round = 0; round < 12; round++) {
    const to = addDays(from, 366 * (round + 1));
    const found = occurrences(start, rule, from, to, skipped);
    if (found.length > 0) return found[0];
    from = addDays(to, 1);
  }
  return null;
}

const ORDINALS: Record<number, string> = { 1: '1.', 2: '2.', 3: '3.', 4: '4.', [-1]: 'letzten' };

/** Short German description with numbers only, e.g. "wöchentlich Do", "quartalsweise am 5.", "jährlich am 03.12.". */
export function describe(rule: Recurrence | null | undefined, start: Day): string {
  if (!rule) return 'einmalig';
  const n = Math.max(1, rule.interval || 1);
  const day = parts(start).day;
  let text: string;
  switch (rule.freq) {
    case 'daily':
      text = n === 1 ? 'täglich' : `alle ${n} Tage`;
      break;
    case 'weekly': {
      const days = (rule.weekdays?.length ? rule.weekdays : [isoWeekday(start)]).map((d) => WEEKDAYS[d - 1]).join(', ');
      text = `${n === 1 ? 'wöchentlich' : `alle ${n} Wochen`} ${days}`;
      break;
    }
    case 'monthly': {
      const base = n === 1 ? 'monatlich' : n === 3 ? 'quartalsweise' : `alle ${n} Monate`;
      const when =
        rule.nth && rule.nthWeekday ? `am ${ORDINALS[rule.nth]} ${WEEKDAYS[rule.nthWeekday - 1]}` : `am ${rule.monthDay ?? day}.`;
      text = `${base} ${when}`;
      break;
    }
    default:
      text = `${n === 1 ? 'jährlich' : `alle ${n} Jahre`} am ${formatDayShort(start)}`;
  }
  if (rule.until) text += ` bis ${formatDay(rule.until)}`;
  if (rule.count) text += ` · ${rule.count}×`;
  return text;
}

/** Sanity check before sending (the server validates the same). */
export function isValidRule(rule: Recurrence): boolean {
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(rule.freq)) return false;
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 999) return false;
  if (rule.count != null && (!Number.isInteger(rule.count) || rule.count < 1 || rule.count > 1000)) return false;
  return true;
}

