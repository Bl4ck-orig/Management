import { describe, expect, it } from 'vitest';
import type { Item, ItemCheck } from '../lib/types';
import { dueRound, laneOf, latestRound, nextRound } from './agenda';

const TODAY = '2026-12-01';

function task(patch: Partial<Item>): Item {
  return {
    id: 'i1',
    projectId: 'p1',
    title: 'Aufgabe',
    description: '',
    status: 'backlog',
    position: 'a0',
    assigneeId: null,
    createdById: 'u1',
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
    doneAt: null,
    seq: 1,
    ...patch,
  };
}

const checks = (...done: string[]): Record<string, ItemCheck> =>
  Object.fromEntries(done.map((date) => [`i1_${date}`, { id: `i1_${date}`, itemId: 'i1', date, done: true, updatedAt: '', seq: 1 }]));

describe('one-off tasks of calendar projects', () => {
  it('are active once their day has come, before that in the backlog', () => {
    expect(laneOf(task({ dueDate: '2026-11-27' }), TODAY)).toBe('active'); // overdue
    expect(laneOf(task({ dueDate: TODAY }), TODAY)).toBe('active');
    expect(laneOf(task({ dueDate: '2026-12-02' }), TODAY)).toBe('backlog');
    expect(laneOf(task({}), TODAY)).toBe('backlog'); // no date
  });

  it('can be started early, and done is done', () => {
    expect(laneOf(task({ dueDate: '2026-12-24', status: 'active' }), TODAY)).toBe('active');
    expect(laneOf(task({ dueDate: '2026-11-27', status: 'done' }), TODAY)).toBe('done');
    expect(laneOf(task({ status: 'planned', dueDate: '2026-12-05' }), TODAY)).toBe('backlog');
  });
});

describe('recurring tasks', () => {
  const weekly = task({ dueDate: '2026-11-15', recurrence: { freq: 'weekly', interval: 1, weekdays: [7] } }); // Sundays

  it('stay in the backlog as a series', () => {
    expect(laneOf(weekly, TODAY)).toBe('backlog');
  });

  it('only the newest round up to today is due', () => {
    expect(latestRound(weekly, TODAY)).toBe('2026-11-29');
    expect(dueRound(weekly, checks('2026-11-15', '2026-11-22'), TODAY)).toBe('2026-11-29');
    // An older round left open doesn't come back once the newest one is done.
    expect(dueRound(weekly, checks('2026-11-29'), TODAY)).toBeNull();
  });

  it('nothing is due before the first round or after the series was ended', () => {
    expect(dueRound(task({ dueDate: '2027-01-01', recurrence: { freq: 'monthly', interval: 6, monthDay: 1 } }), {}, TODAY)).toBeNull();
    expect(dueRound({ ...weekly, status: 'done' }, {}, TODAY)).toBeNull();
  });

  it('a round due today counts, and the next one is after today', () => {
    const monthly = task({ dueDate: '2026-12-01', recurrence: { freq: 'monthly', interval: 1, monthDay: 1 } });
    expect(dueRound(monthly, {}, TODAY)).toBe(TODAY);
    expect(nextRound(monthly, TODAY)).toBe('2027-01-01');
  });

  it('finds the newest round of rare rhythms too', () => {
    const quarterly = task({ dueDate: '2026-10-01', recurrence: { freq: 'monthly', interval: 3, monthDay: 1 } });
    expect(latestRound(quarterly, TODAY)).toBe('2026-10-01');
    const yearly = task({ dueDate: '2023-06-30', recurrence: { freq: 'yearly', interval: 1 } });
    expect(latestRound(yearly, TODAY)).toBe('2026-06-30');
  });
});
