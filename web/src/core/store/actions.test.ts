import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Day } from '../lib/dates';
import type { CalendarRole, Item, Project, Status } from '../lib/types';
import { clearDueDate, createItem, moveItem, setProjectCalendar } from './actions';
import { derive, emptyServer, useStore, type Mutation } from './store';

// The rule for lists in the Kalender: what is on their board (Eingeplant, Aktiv) has a day, so the Kalender shows it.
// Nobody is signed in here, so the changes only queue up – nothing is sent.

const TODAY = '2026-12-06';

const project = (id: string, calendar: CalendarRole | null = null): Project => ({
  id,
  name: id,
  position: 'a0',
  color: null,
  calendar,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-01T10:00:00Z',
  seq: 1,
});

const task = (id: string, status: Status, dueDate: Day | null = null, projectId = 'list'): Item => ({
  id,
  projectId,
  title: id,
  description: '',
  status,
  position: 'a0',
  assigneeId: null,
  createdById: 'me',
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-01T10:00:00Z',
  doneAt: status === 'done' ? '2026-11-02T10:00:00Z' : null,
  seq: 1,
  dueDate,
});

function given(projects: Project[], items: Item[]) {
  const server = {
    ...emptyServer(),
    projects: Object.fromEntries(projects.map((p) => [p.id, p])),
    items: Object.fromEntries(items.map((i) => [i.id, i])),
  };
  useStore.setState({ me: { id: 'me', name: 'Test', email: 'test@example.invalid', initials: 'T' }, server, pending: [], view: derive(server, []) });
}

const queued = (): Mutation[] => useStore.getState().pending.map((p) => p.m);
const dayOfItem = (id: string) => useStore.getState().view.items[id]?.dueDate ?? null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 6, 14, 30)); // 06.12.2026, afternoon on this device
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a list going into the Kalender', () => {
  it('gives what is on its board without a day today', () => {
    given(
      [project('list'), project('other')],
      [
        task('backlog', 'backlog'),
        task('planned', 'planned'),
        task('active', 'active'),
        task('dated', 'active', '2026-12-24'),
        task('done', 'done'),
        task('elsewhere', 'active', null, 'other'),
      ],
    );

    setProjectCalendar('list', 'tasks');

    expect(queued()[0]).toEqual({ type: 'project.update', id: 'list', patch: { calendar: 'tasks' } });
    const dated = queued().filter((m) => m.type === 'item.update');
    expect(dated.map((m) => m.type === 'item.update' && m.id).sort()).toEqual(['active', 'planned']);
    expect(dated.every((m) => m.type === 'item.update' && m.patch.dueDate === TODAY && Object.keys(m.patch).length === 1)).toBe(true);
    // Shown at once, before the server has answered.
    expect(dayOfItem('planned')).toBe(TODAY);
    expect(dayOfItem('active')).toBe(TODAY);
    // Untouched: the backlog, what has a day already, what is done, other lists.
    expect(dayOfItem('backlog')).toBeNull();
    expect(dayOfItem('dated')).toBe('2026-12-24');
    expect(dayOfItem('done')).toBeNull();
    expect(dayOfItem('elsewhere')).toBeNull();
  });

  it('changes no days when it only switches calendars or leaves the Kalender', () => {
    given([project('list', 'tasks')], [task('active', 'active'), task('due', 'active', '2026-12-01')]);

    setProjectCalendar('list', 'recurring');
    setProjectCalendar('list', null);

    expect(queued()).toEqual([
      { type: 'project.update', id: 'list', patch: { calendar: 'recurring' } },
      { type: 'project.update', id: 'list', patch: { calendar: null } },
    ]);
    expect(dayOfItem('due')).toBe('2026-12-01');
  });
});

describe('the board of a list in the Kalender', () => {
  it('"Aufgabe für jetzt" is due today, a new backlog task has no day', () => {
    given([project('list', 'tasks'), project('other')], []);

    const now = createItem('list', 'active', 'Milch', 'end')!;
    const later = createItem('list', 'backlog', 'Irgendwann', 'start')!;
    const normal = createItem('other', 'active', 'Normale Liste', 'end')!;

    expect(dayOfItem(now)).toBe(TODAY);
    expect(dayOfItem(later)).toBeNull();
    expect(dayOfItem(normal)).toBeNull();
  });

  it('"Jetzt" gives a task without a day today, one with a day keeps it', () => {
    given([project('list', 'tasks')], [task('undated', 'backlog'), task('upcoming', 'backlog', '2026-12-24')]);

    moveItem('undated', 'active', 'end');
    moveItem('upcoming', 'active', 'end');

    expect(dayOfItem('undated')).toBe(TODAY);
    expect(dayOfItem('upcoming')).toBe('2026-12-24');
    expect(useStore.getState().view.items.upcoming.status).toBe('active');
  });

  it('a list outside the Kalender keeps working without days', () => {
    given([project('list')], [task('idea', 'backlog')]);

    moveItem('idea', 'planned', 'end');
    moveItem('idea', 'active', 'end');

    expect(useStore.getState().view.items.idea.status).toBe('active');
    expect(dayOfItem('idea')).toBeNull();
  });

  it('"Datum entfernen" takes a task off the board, back to the top of the backlog', () => {
    given(
      [project('list', 'tasks'), project('other')],
      [task('first', 'backlog'), task('due', 'active', TODAY), task('upcoming', 'backlog', '2026-12-24'), task('normal', 'active', '2026-12-01', 'other')],
    );

    clearDueDate('due');
    clearDueDate('upcoming');
    clearDueDate('normal');

    const items = useStore.getState().view.items;
    expect(items.due).toMatchObject({ dueDate: null, recurrence: null, status: 'backlog' });
    expect(items.due.position < items.first.position).toBe(true);
    expect(items.upcoming).toMatchObject({ dueDate: null, status: 'backlog' });
    // Outside the Kalender the status is no question of the day.
    expect(items.normal).toMatchObject({ dueDate: null, status: 'active' });
  });
});
