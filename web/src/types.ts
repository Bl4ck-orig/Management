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
