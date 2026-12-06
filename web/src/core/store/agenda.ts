/**
 * Projects shown in the Kalender work by date – the Taskboard and the Kalender agree on this:
 * - A one-off task is due from its day on. Open and due → "Aktiv" in the Taskboard, and once its day is over
 *   "Ausstehend" on today in the Kalender.
 * - A recurring task stays in the backlog. Only its newest round up to today counts; an older round left open is
 *   considered skipped (it stays open on its own day in the Kalender).
 * - What is on the board (Eingeplant, Aktiv) is due, so it always has a day: without one it gets today – when the
 *   project goes into the Kalender, and when a task is put on its board. So it shows in the Kalender too.
 */
import { addDays, type Day } from '../lib/dates';
import { nextOccurrence, occurrences } from '../lib/recurrence';
import type { Item, ItemCheck, Status } from '../lib/types';
import { checkId } from './store';

export type Lane = 'backlog' | 'active' | 'done';

/** "Eingeplant" or "Aktiv": on the board – in a calendar project that means due, so such a task needs a day. */
export const onBoard = (status: Status): boolean => status === 'planned' || status === 'active';

/**
 * The tasks of a project that get today's date when it goes into the Kalender: the ones on its board without a day.
 * Otherwise the Kalender wouldn't show them, and planned ones would drop into the backlog ("Ohne Datum").
 */
export function undatedOnBoard(items: Record<string, Item>, projectId: string): Item[] {
  return Object.values(items).filter((item) => item.projectId === projectId && onBoard(item.status) && !item.dueDate);
}

/** Where a task of such a project belongs: its date decides, not the Eingeplant/Aktiv columns. */
export function laneOf(item: Item, today: Day): Lane {
  if (item.status === 'done') return 'done';
  if (item.recurrence) return 'backlog'; // the series itself; its rounds come and go
  if (item.status === 'active' || (item.dueDate != null && item.dueDate <= today)) return 'active';
  return 'backlog';
}

/** How far back the newest round is searched: enough for rhythms up to "every 3 years". */
const LOOK_BACK_DAYS = 3 * 366;

/** The newest round of a recurring task up to today; null before its first round or once the series is over. */
export function latestRound(item: Item, today: Day): Day | null {
  if (!item.recurrence || !item.dueDate || item.status === 'done' || item.dueDate > today) return null;
  const back = addDays(today, -LOOK_BACK_DAYS);
  return occurrences(item.dueDate, item.recurrence, back > item.dueDate ? back : item.dueDate, today).at(-1) ?? null;
}

/** The round that is due now: the newest one up to today, unless it is ticked off already. */
export function dueRound(item: Item, checks: Record<string, ItemCheck>, today: Day): Day | null {
  const round = latestRound(item, today);
  return round !== null && checks[checkId(item.id, round)]?.done !== true ? round : null;
}

/** The next round after today (null: the series is over). */
export function nextRound(item: Item, today: Day): Day | null {
  if (!item.recurrence || !item.dueDate || item.status === 'done') return null;
  return nextOccurrence(item.dueDate, item.recurrence, addDays(today, 1));
}
