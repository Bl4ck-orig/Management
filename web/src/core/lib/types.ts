import type { Day } from './dates';
import type { Recurrence } from './recurrence';

/** Where an item lives: backlog → board (planned, active) → done archive. */
export type Status = 'backlog' | 'planned' | 'active' | 'done';

/** The three tabs of a project. */
export type ProjectView = 'backlog' | 'board' | 'done';

export interface User {
  id: string;
  name: string;
  initials: string;
  disabled: boolean;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  initials: string;
  /** "admin" may open Management. */
  role?: Role;
  /** Signed in with a start password: first set an own one. */
  mustChangePassword?: boolean;
}

export type Role = 'admin' | 'member';


/** A project shown in the calendar: one-off tasks created there go to "tasks", recurring ones to "recurring". */
export type CalendarRole = 'tasks' | 'recurring';

/**
 * Where a project is listed in the sidebar: "projects" (things with a goal, like a game) or "areas" (ongoing lists
 * like General or recurring chores). Both work the same; it only keeps the list tidy.
 */
export type ProjectSection = 'projects' | 'areas';

export interface Project {
  id: string;
  name: string;
  /** Fractional index key for the order in the sidebar (missing in caches from before the feature). */
  position: string;
  /** "#rrggbb" or null for no color. */
  color: string | null;
  /** Shown in the calendar as one of its calendars (missing = no). */
  calendar?: CalendarRole | null;
  /** Sidebar section (missing = "projects"). */
  section?: ProjectSection | null;
  createdAt: string;
  updatedAt: string;
  /** Change sequence number of the last server write (0 = not yet confirmed). */
  seq: number;
  deleted?: boolean;
}

export interface Item {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: Status;
  /** Fractional index key, compared as plain string (never with localeCompare). */
  position: string;
  assigneeId: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  seq: number;
  deleted?: boolean;
  /** Calendar day: when a one-off task is due, or the first day of a recurring one. */
  dueDate?: Day | null;
  /** Optional time of day "HH:mm" on `dueDate` (every round of a recurring task): the Kalender app reminds then. */
  dueTime?: string | null;
  recurrence?: Recurrence | null;
}

export type EntryKind = 'appointment' | 'birthday';

/** An appointment or birthday – private to its owner, not part of the Taskboard. */
export interface CalendarEntry {
  id: string;
  kind: EntryKind;
  /** For birthdays: the person's name. */
  title: string;
  notes: string;
  /** First day; for birthdays the birth date (its year only counts if yearKnown). */
  date: Day;
  /** "HH:mm"; null = all day. */
  startTime: string | null;
  endTime: string | null;
  recurrence: Recurrence | null;
  /** Days left out of a series. */
  skipped: Day[];
  yearKnown: boolean;
  /** Appointments: an own color from the project palette ("#rrggbb"); null/missing = the usual one. */
  color?: string | null;
  createdAt: string;
  updatedAt: string;
  seq: number;
  deleted?: boolean;
}

/** One round of a recurring task ticked off in the calendar. id = `${itemId}_${date}`. */
export interface ItemCheck {
  id: string;
  itemId: string;
  date: Day;
  done: boolean;
  updatedAt: string;
  seq: number;
  deleted?: boolean;
}

/** How a note's text is written: plain text (notes from before the editor, imports) or the editor's HTML. */
export type NoteFormat = 'text' | 'html';

/** A note (Notes) – private to its owner. */
export interface Note {
  id: string;
  /** One line; may be empty (the list then shows the first line of the text). */
  title: string;
  /** The text as `format` says: plain text with "\n" line breaks, or the editor's HTML. */
  body: string;
  /** Missing in caches from before the editor: plain text. */
  format?: NoteFormat;
  pinned: boolean;
  /**
   * Its place in the list, set by moving it there: an order key (fractional index) – the largest one on top, pinned and
   * other notes each in their own group. Missing in caches from before the order.
   */
  position?: string;
  /** In the trash since (ISO time); null = not in the trash. After 30 days it is deleted for good. */
  trashedAt: string | null;
  /** Last change of title or text – pinning, moving or trashing doesn't count. */
  editedAt: string;
  createdAt: string;
  updatedAt: string;
  seq: number;
  deleted?: boolean;
}

export interface SyncResponse {
  seq: number;
  full: boolean;
  users: User[];
  projects: Project[];
  items: Item[];
  entries?: CalendarEntry[];
  checks?: ItemCheck[];
  calendarSettings?: CalendarSettings;
  notes?: Note[];
}

/** The person's calendar settings (Kalender). */
export interface CalendarSettings {
  /** "HH:mm": when the day reminders come. */
  reminderTime: string;
  /** The list (project) new one-off tasks go to; null = the first list for tasks. Missing from older servers. */
  taskListId?: string | null;
  seq: number;
}

export interface DeletedResponse {
  id: string;
  seq: number;
}

/** The Android app build the server offers for download (GET /api/app/android). */
export interface AndroidRelease {
  versionCode: number;
  versionName: string;
  size: number;
  publishedAt: string;
}
