import type { Role } from './core/lib/types';

/** An account as Management shows it. */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: Role;
  disabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export type LoginResult = 'success' | 'wrongPassword' | 'unknownUser' | 'disabled' | 'blocked';

export interface LoginAttempt {
  id: number;
  at: string;
  /** What was typed in as e-mail ("" when unknown). */
  email: string;
  userId: string | null;
  userName: string | null;
  result: LoginResult;
  ip: string;
  userAgent: string;
  /** Where the IP address is, e.g. "Hannover, Niedersachsen, Deutschland" ("" when unknown). */
  location: string;
}

/** One thing the nightly backup copies: a database, or the server's settings. */
export interface BackupItem {
  name: string;
  /** The state of the newest copy on the Storage Box; null = there is none yet. */
  lastOkAt: string | null;
  /** In bytes. */
  size: number | null;
  error: string | null;
  /** The database no longer exists on the server. */
  gone: boolean;
}

export interface BackupReport {
  finishedAt: string;
  /** There should have been another run since then. */
  overdue: boolean;
  /** What is wrong, as a sentence – null while everything works. */
  problem: string | null;
  items: BackupItem[];
}
