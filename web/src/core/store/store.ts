import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { byPosition } from '../lib/positions';
import type { CalendarEntry, CalendarSettings, Item, ItemCheck, Me, Note, Project, Status, User } from '../lib/types';

export type NewItem = Pick<Item, 'id' | 'projectId' | 'title' | 'description' | 'status' | 'position' | 'assigneeId'> &
  Partial<Pick<Item, 'dueDate' | 'dueTime' | 'recurrence'>>;
export type ItemPatch = Partial<
  Pick<Item, 'projectId' | 'title' | 'description' | 'status' | 'position' | 'assigneeId' | 'dueDate' | 'dueTime' | 'recurrence'>
>;
export type NewProject = Pick<Project, 'id' | 'name' | 'position' | 'color' | 'section'>;
export type ProjectPatch = Partial<Pick<Project, 'name' | 'position' | 'color' | 'calendar' | 'section'>>;
export type NewEntry = Pick<
  CalendarEntry,
  'id' | 'kind' | 'title' | 'notes' | 'date' | 'startTime' | 'endTime' | 'recurrence' | 'skipped' | 'yearKnown' | 'color'
>;
export type EntryPatch = Partial<Omit<NewEntry, 'id' | 'kind'>>;
export type CheckChange = { itemId: string; date: string; done: boolean };
/** `trashed`: into the trash (true) or back out of it (false) – the server notes when. */
/** A `body` without `format` is plain text – as the server reads it. */
export type NotePatch = Partial<Pick<Note, 'title' | 'body' | 'format' | 'pinned' | 'position'>> & { trashed?: boolean };
export type NewNote = Pick<Note, 'id'> & NotePatch;

export const checkId = (itemId: string, date: string) => `${itemId}_${date}`;

/** A change the user made that still has to reach the server. */
export type Mutation =
  | { type: 'project.create'; project: NewProject }
  | { type: 'project.update'; id: string; patch: ProjectPatch }
  | { type: 'project.delete'; id: string }
  | { type: 'item.create'; item: NewItem }
  | { type: 'item.update'; id: string; patch: ItemPatch }
  | { type: 'item.delete'; id: string }
  | { type: 'entry.create'; entry: NewEntry }
  | { type: 'entry.update'; id: string; patch: EntryPatch }
  | { type: 'entry.delete'; id: string }
  | { type: 'check.set'; check: CheckChange }
  | { type: 'note.create'; note: NewNote }
  | { type: 'note.update'; id: string; patch: NotePatch }
  | { type: 'note.delete'; id: string };

export interface PendingMutation {
  mid: string;
  /** When the user made the change (used as optimistic timestamp). */
  at: string;
  userId: string;
  attempts: number;
  m: Mutation;
}

/** The last state confirmed by the server. */
export interface ServerState {
  seq: number;
  users: Record<string, User>;
  projects: Record<string, Project>;
  items: Record<string, Item>;
  /** Your appointments and birthdays. */
  entries: Record<string, CalendarEntry>;
  /** Ticked-off rounds of recurring tasks. */
  checks: Record<string, ItemCheck>;
  /** Your calendar settings (reminder time); null until the first pull (and in caches from before). */
  calendarSettings?: CalendarSettings | null;
  /** Your notes (Notes), those in the trash included. */
  notes: Record<string, Note>;
  /** id → seq of its deletion, so a late, older copy can't bring a deleted entity back. */
  tombstones: Record<string, number>;
}

/** What the UI shows: server state with all pending local changes applied on top. */
export interface ViewState {
  projects: Record<string, Project>;
  items: Record<string, Item>;
  entries: Record<string, CalendarEntry>;
  checks: Record<string, ItemCheck>;
  notes: Record<string, Note>;
}

export interface State {
  auth: 'unknown' | 'authenticated' | 'anonymous';
  bootError: string | null;
  me: Me | null;
  server: ServerState;
  pending: PendingMutation[];
  view: ViewState;
  /** True once data is available (from the local cache or the first pull). */
  hydrated: boolean;
  online: boolean;
  notice: string | null;
  updateApp: (() => void) | null;
}

export const emptyServer = (): ServerState => ({
  seq: 0,
  users: {},
  projects: {},
  items: {},
  entries: {},
  checks: {},
  calendarSettings: null,
  notes: {},
  tombstones: {},
});
export const emptyView = (): ViewState => ({ projects: {}, items: {}, entries: {}, checks: {}, notes: {} });

export const useStore = create<State>()(() => ({
  auth: 'unknown',
  bootError: null,
  me: null,
  server: emptyServer(),
  pending: [],
  view: emptyView(),
  hydrated: false,
  online: true,
  notice: null,
  updateApp: null,
}));

export function derive(server: ServerState, pending: PendingMutation[]): ViewState {
  const base: ViewState = {
    projects: server.projects,
    items: server.items,
    entries: server.entries,
    checks: server.checks,
    notes: server.notes,
  };
  if (pending.length === 0) return base;
  const view: ViewState = {
    projects: { ...base.projects },
    items: { ...base.items },
    entries: { ...base.entries },
    checks: { ...base.checks },
    notes: { ...base.notes },
  };
  for (const p of pending) applyMutation(view, p);
  return view;
}

function applyMutation({ projects, items, entries, checks, notes }: ViewState, p: PendingMutation): void {
  const m = p.m;
  switch (m.type) {
    case 'project.create':
      if (!projects[m.project.id]) projects[m.project.id] = { ...m.project, createdAt: p.at, updatedAt: p.at, seq: 0 };
      break;
    case 'project.update': {
      const current = projects[m.id];
      if (current) projects[m.id] = { ...current, ...m.patch, updatedAt: p.at };
      break;
    }
    case 'project.delete':
      delete projects[m.id];
      for (const id in items) if (items[id].projectId === m.id) delete items[id];
      break;
    case 'item.create':
      if (!items[m.item.id]) {
        items[m.item.id] = {
          ...m.item,
          createdById: p.userId,
          createdAt: p.at,
          updatedAt: p.at,
          doneAt: m.item.status === 'done' ? p.at : null,
          seq: 0,
        };
      }
      break;
    case 'item.update': {
      const current = items[m.id];
      if (!current) break;
      const next: Item = { ...current, ...m.patch, updatedAt: p.at };
      if (m.patch.status !== undefined && m.patch.status !== current.status) {
        next.doneAt = m.patch.status === 'done' ? p.at : null;
      }
      items[m.id] = next;
      break;
    }
    case 'item.delete':
      delete items[m.id];
      break;
    case 'entry.create':
      if (!entries[m.entry.id]) entries[m.entry.id] = { ...m.entry, createdAt: p.at, updatedAt: p.at, seq: 0 };
      break;
    case 'entry.update': {
      const current = entries[m.id];
      if (current) entries[m.id] = { ...current, ...m.patch, updatedAt: p.at };
      break;
    }
    case 'entry.delete':
      delete entries[m.id];
      break;
    case 'check.set': {
      const id = checkId(m.check.itemId, m.check.date);
      checks[id] = { id, ...m.check, updatedAt: p.at, seq: checks[id]?.seq ?? 0 };
      break;
    }
    case 'note.create':
      if (!notes[m.note.id]) {
        const { trashed, ...fields } = m.note;
        notes[m.note.id] = {
          title: '',
          body: '',
          format: 'text',
          pinned: false,
          position: '',
          ...fields,
          trashedAt: trashed ? p.at : null,
          editedAt: p.at,
          createdAt: p.at,
          updatedAt: p.at,
          seq: 0,
        };
      }
      break;
    case 'note.update': {
      const current = notes[m.id];
      if (!current) break;
      const { trashed, ...fields } = m.patch;
      const next: Note = { ...current, ...fields, updatedAt: p.at };
      if (fields.body !== undefined) next.format = fields.format ?? 'text';
      const edited =
        (fields.title !== undefined && fields.title !== current.title) ||
        (fields.body !== undefined && fields.body !== current.body) ||
        (next.format ?? 'text') !== (current.format ?? 'text');
      if (edited) next.editedAt = p.at;
      if (trashed !== undefined) next.trashedAt = trashed ? (current.trashedAt ?? p.at) : null;
      notes[m.id] = next;
      break;
    }
    case 'note.delete':
      delete notes[m.id];
      break;
  }
}

// ---------- selectors ----------

/** Sidebar order: by position key, then by name (projects from before the order feature have none). */
export function byProjectOrder(a: Project, b: Project): number {
  const pa = a.position ?? '';
  const pb = b.position ?? '';
  if (pa !== pb) return pa < pb ? -1 : 1;
  return a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export const sortedProjects = (projects: Record<string, Project>) => Object.values(projects).sort(byProjectOrder);

export const useSortedProjects = () => useStore(useShallow((s) => sortedProjects(s.view.projects)));

const doneTime = (item: Item) => (item.doneAt ? Date.parse(item.doneAt) : 0);
const byDoneDesc = (a: Item, b: Item) => doneTime(b) - doneTime(a) || byPosition(a, b);

/** Items of one list, in display order (done: newest first). */
export function itemsOf(items: Record<string, Item>, projectId: string, status: Status): Item[] {
  const list: Item[] = [];
  for (const id in items) {
    const item = items[id];
    if (item.projectId === projectId && item.status === status) list.push(item);
  }
  return list.sort(status === 'done' ? byDoneDesc : byPosition);
}

export interface Counts {
  backlog: number;
  planned: number;
  active: number;
  done: number;
}

export function countsOf(items: Record<string, Item>, projectId: string): Counts {
  const counts: Counts = { backlog: 0, planned: 0, active: 0, done: 0 };
  for (const id in items) if (items[id].projectId === projectId) counts[items[id].status]++;
  return counts;
}

export const useItems = (projectId: string, status: Status) =>
  useStore(useShallow((s) => itemsOf(s.view.items, projectId, status)));

export const useItemIds = (projectId: string, status: Status) =>
  useStore(useShallow((s) => itemsOf(s.view.items, projectId, status).map((i) => i.id)));

export const useCounts = (projectId: string) => useStore(useShallow((s) => countsOf(s.view.items, projectId)));

export const useActiveUsers = () =>
  useStore(
    useShallow((s) =>
      Object.values(s.server.users)
        .filter((u) => !u.disabled)
        .sort((a, b) => a.name.localeCompare(b.name, 'de')),
    ),
  );

/** Assignee badges only make sense once there's more than one person. */
export const useShowAssignees = () =>
  useStore((s) => Object.values(s.server.users).filter((u) => !u.disabled).length > 1);
