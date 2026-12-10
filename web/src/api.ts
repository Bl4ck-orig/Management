import { api } from './core/lib/api';
import type { Role } from './core/lib/types';
import type { AdminUser, BackupReport, LoginAttempt, LoginResult } from './types';

/** Management talks to the server directly (no offline queue): admin changes should take effect – or fail – right away. */

export const listUsers = () => api<AdminUser[]>('GET', '/api/admin/users');

export const createUser = (user: { name: string; email: string; role: Role; password: string }) =>
  api<AdminUser>('POST', '/api/admin/users', user);

export const updateUser = (id: string, patch: Partial<{ name: string; email: string; role: Role; disabled: boolean }>) =>
  api<AdminUser>('PATCH', `/api/admin/users/${id}`, patch);

export const setStartPassword = (id: string, password: string) =>
  api<AdminUser>('POST', `/api/admin/users/${id}/password`, { password });

export const deleteUser = (id: string) => api<void>('DELETE', `/api/admin/users/${id}`);

export function listAttempts(options: { userId?: string; failed?: boolean; limit?: number } = {}) {
  const query = new URLSearchParams();
  if (options.userId) query.set('userId', options.userId);
  if (options.failed) query.set('failed', 'true');
  query.set('limit', String(options.limit ?? 200));
  return api<LoginAttempt[]>('GET', `/api/admin/login-attempts?${query}`);
}

/** How the last nightly backup went; null where none was ever set up. */
export const getBackup = async () => (await api<{ report: BackupReport | null }>('GET', '/api/admin/backup')).report;

// Letters and digits that can't be mixed up when read out or typed from a phone screen (no 0/O, 1/l/I).
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A start password like "Kx7m-Pq4r-Ht9w": random, 14 characters, easy to pass on. */
export function generatePassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((group) => group.join('')).join('-');
}

export const RESULT_LABELS: Record<LoginResult, string> = {
  success: 'Erfolgreich',
  wrongPassword: 'Falsches Passwort',
  unknownUser: 'Unbekannte E-Mail',
  disabled: 'Konto deaktiviert',
  blocked: 'Gesperrt – zu viele Versuche',
};

export const ROLE_LABELS: Record<Role, string> = { admin: 'Admin', member: 'Mitarbeiter' };

/** "Chrome · Android", "Kalender-App", "curl" – enough to recognize a device. */
export function describeDevice(userAgent: string): string {
  if (!userAgent) return '–';
  if (/KalenderApp\//.test(userAgent)) return 'Kalender-App';
  if (/TaskboardApp\//.test(userAgent)) return 'Taskboard-App';
  if (/NotesApp\//.test(userAgent)) return 'Notes-App';
  const os = /Android/.test(userAgent)
    ? 'Android'
    : /iPhone|iPad/.test(userAgent)
      ? 'iOS'
      : /Windows/.test(userAgent)
        ? 'Windows'
        : /Mac OS X/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null;
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : null;
  if (browser || os) return [browser, os].filter(Boolean).join(' · ');
  return userAgent.split(/[ /]/)[0].slice(0, 30); // e.g. curl, python-requests
}
