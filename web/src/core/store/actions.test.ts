import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Day } from '../lib/dates';
import type { CalendarRole, Item, Project, Status } from '../lib/types';
import { clearDueDate, createItem, moveItem, moveToProject, setDueDay, setProjectCalendar } from './actions';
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

  it('putting a task off takes it off the board until its day, the time stays', () => {
    given(
      [project('list', 'tasks'), project('other')],
      [
        { ...task('now', 'active', TODAY), dueTime: '14:00' },
        task('overdue', 'backlog', '2026-12-01'),
        task('normal', 'active', null, 'other'),
      ],
    );

    setDueDay('now', '2026-12-07');
    setDueDay('overdue', TODAY);
    setDueDay('normal', '2026-12-07');

    const items = useStore.getState().view.items;
    expect(items.now).toMatchObject({ dueDate: '2026-12-07', dueTime: '14:00', status: 'backlog' });
    expect(items.overdue).toMatchObject({ dueDate: TODAY, status: 'backlog' }); // due today: its day puts it on the board
    expect(items.normal).toMatchObject({ dueDate: '2026-12-07', status: 'active' });
  });

  it('"Morgen" also sends back what was only pulled forward, and nothing is sent without a change', () => {
    given([project('list', 'tasks')], [task('early', 'active', '2026-12-07'), task('due', 'active', TODAY), task('someday', 'backlog')]);

    setDueDay('due', TODAY);
    setDueDay('someday', null);
    expect(queued()).toEqual([]);

    setDueDay('early', '2026-12-07');
    expect(useStore.getState().view.items.early).toMatchObject({ dueDate: '2026-12-07', status: 'backlog' });
    setDueDay('due', null);
    expect(useStore.getState().view.items.due).toMatchObject({ dueDate: null, status: 'backlog' });
  });
});

describe('moving an item to another list', () => {
  const at = (id: string) => useStore.getState().view.items[id];

  it('keeps its status: on top of the backlog, at the end of a board list', () => {
    given(
      [project('list'), project('other')],
      [
        task('idea', 'backlog'),
        task('planned', 'planned'),
        task('done', 'done'),
        { ...task('first', 'backlog', null, 'other'), position: 'a5' },
        { ...task('next', 'planned', null, 'other'), position: 'a5' },
      ],
    );

    moveToProject('idea', 'other');
    moveToProject('planned', 'other');
    moveToProject('done', 'other');

    expect(at('idea')).toMatchObject({ projectId: 'other', status: 'backlog' });
    expect(at('idea').position < at('first').position).toBe(true);
    expect(at('planned')).toMatchObject({ projectId: 'other', status: 'planned', dueDate: null });
    expect(at('planned').position > at('next').position).toBe(true);
    expect(at('done')).toMatchObject({ projectId: 'other', status: 'done', doneAt: '2026-11-02T10:00:00Z' });
    // One change each, so nothing is lost in between.
    expect(queued().map((m) => m.type)).toEqual(['item.update', 'item.update', 'item.update']);
  });

  it('into the Kalender: what is on the board is due today, the backlog has no day', () => {
    given([project('list'), project('calendar', 'tasks')], [task('idea', 'backlog'), task('active', 'active')]);

    moveToProject('idea', 'calendar');
    moveToProject('active', 'calendar');

    expect(at('idea')).toMatchObject({ projectId: 'calendar', status: 'backlog', dueDate: null });
    expect(at('active')).toMatchObject({ projectId: 'calendar', status: 'active', dueDate: TODAY });
  });

  it('out of the Kalender: what is due there is active here, the rest waits in the backlog', () => {
    given(
      [project('list', 'tasks'), project('other')],
      [task('due', 'backlog', TODAY), task('upcoming', 'backlog', '2026-12-24'), task('undated', 'backlog'), task('done', 'done', TODAY)],
    );

    for (const id of ['due', 'upcoming', 'undated', 'done']) moveToProject(id, 'other');

    expect(at('due')).toMatchObject({ projectId: 'other', status: 'active', assigneeId: 'me', dueDate: TODAY });
    expect(at('upcoming')).toMatchObject({ projectId: 'other', status: 'backlog', dueDate: '2026-12-24' });
    expect(at('undated')).toMatchObject({ projectId: 'other', status: 'backlog' });
    expect(at('done')).toMatchObject({ projectId: 'other', status: 'done' });
  });

  it('does nothing for the same list, or one that is gone', () => {
    given([project('list')], [task('idea', 'backlog')]);
    moveToProject('idea', 'list');
    moveToProject('idea', 'gone');
    expect(queued()).toEqual([]);
  });
});
