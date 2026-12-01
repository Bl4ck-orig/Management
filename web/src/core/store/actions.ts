import type { Day } from '../lib/dates';
import { keyBetween } from '../lib/positions';
import type { CalendarRole, Item, Project, ProjectSection, Status } from '../lib/types';
import { uuid } from '../lib/util';
import { itemsOf, sortedProjects, useStore, type ItemPatch } from './store';
import { enqueue } from './sync';

/** Every action below returns immediately; syncing happens in the background. */

function positionIn(projectId: string, status: Status, placement: 'start' | 'end', excludeId?: string): string {
  const list = itemsOf(useStore.getState().view.items, projectId, status).filter((i) => i.id !== excludeId);
  return placement === 'start'
    ? keyBetween(null, list[0]?.position ?? null)
    : keyBetween(list.at(-1)?.position ?? null, null);
}

/** New projects go to the end of the sidebar. */
export function createProject(name: string, section: ProjectSection = 'projects'): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const id = uuid();
  const last = sortedProjects(useStore.getState().view.projects).at(-1);
  const position = keyBetween(last?.position ?? null, null);
  enqueue({ type: 'project.create', project: { id, name: trimmed, position, color: null, ...(section === 'areas' && { section }) } });
  return id;
}

/** "projects" or "areas": the sidebar list the project shows up in (at its end). */
export function setProjectSection(id: string, section: ProjectSection): void {
  const current = useStore.getState().view.projects[id];
  if (!current || (current.section ?? 'projects') === section) return;
  const last = sortedProjects(useStore.getState().view.projects).filter((p) => p.id !== id).at(-1);
  enqueue({ type: 'project.update', id, patch: { section, position: keyBetween(last?.position ?? null, null) } });
}

export function renameProject(id: string, name: string): void {
  const trimmed = name.trim();
  const current = useStore.getState().view.projects[id];
  if (!trimmed || !current || current.name === trimmed) return;
  enqueue({ type: 'project.update', id, patch: { name: trimmed } });
}

/**
 * Moves a project to `index` of `list` (its sidebar section; default: all projects): only its own key changes,
 * to one between its new neighbours in that list.
 */
export function moveProject(id: string, index: number, list?: readonly Project[]): void {
  const others = (list ?? sortedProjects(useStore.getState().view.projects)).filter((p) => p.id !== id);
  const position = keyBetween(others[index - 1]?.position ?? null, others[index]?.position ?? null);
  enqueue({ type: 'project.update', id, patch: { position } });
}

export function setProjectColor(id: string, color: string | null): void {
  const current = useStore.getState().view.projects[id];
  if (!current || (current.color ?? null) === color) return;
  enqueue({ type: 'project.update', id, patch: { color } });
}

/** Shows the project's dated tasks in the calendar: "tasks" (one-off), "recurring" or not at all (null). */
export function setProjectCalendar(id: string, calendar: CalendarRole | null): void {
  const current = useStore.getState().view.projects[id];
  if (!current || (current.calendar ?? null) === calendar) return;
  enqueue({ type: 'project.update', id, patch: { calendar } });
}

export function deleteProject(id: string): void {
  enqueue({ type: 'project.delete', id });
}

export function createItem(
  projectId: string,
  status: Status,
  title: string,
  placement: 'start' | 'end',
  extra: Partial<Pick<Item, 'description' | 'dueDate' | 'recurrence'>> = {},
): string | null {
  const trimmed = title.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  const me = useStore.getState().me;
  const id = uuid();
  enqueue({
    type: 'item.create',
    item: {
      id,
      projectId,
      title: trimmed,
      description: extra.description ?? '',
      status,
      position: positionIn(projectId, status, placement),
      assigneeId: status === 'active' ? (me?.id ?? null) : null,
      ...(extra.dueDate ? { dueDate: extra.dueDate, recurrence: extra.recurrence ?? null } : {}),
    },
  });
  return id;
}

export function updateItem(id: string, patch: ItemPatch): void {
  enqueue({ type: 'item.update', id, patch });
}

/**
 * Moves an item to a list (or to another spot in its list).
 * Moving it to "Aktiv" assigns it to you if nobody has it yet – so later everyone sees who works on what.
 */
export function moveItem(id: string, status: Status, placement: 'start' | 'end' | { position: string }): void {
  const { view, me } = useStore.getState();
  const item = view.items[id];
  if (!item) return;

  const patch: ItemPatch = {};
  if (status !== item.status) patch.status = status;
  if (status !== 'done') {
    patch.position = typeof placement === 'object' ? placement.position : positionIn(item.projectId, status, placement, id);
  }
  if (status === 'active' && !item.assigneeId && me) patch.assigneeId = me.id;
  if (Object.keys(patch).length > 0) enqueue({ type: 'item.update', id, patch });
}

export function deleteItem(id: string): void {
  enqueue({ type: 'item.delete', id });
}

/** Ticks one round of a recurring task off (or opens it again). The task itself stays as it is. */
export function setRoundDone(itemId: string, date: Day, done: boolean): void {
  enqueue({ type: 'check.set', check: { itemId, date, done } });
}
