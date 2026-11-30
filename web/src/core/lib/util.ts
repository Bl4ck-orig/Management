import { dayOf, formatDay, formatDayLong } from './dates';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** RFC 4122 v4 id. crypto.randomUUID only exists on https/localhost, so fall back to getRandomValues. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const timeFormat = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** "Heute", "Gestern" or e.g. "Mo 24.11.2026" – numbers, no month names. */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return 'Heute';
  if (days === 1) return 'Gestern';
  return formatDayLong(dayOf(date));
}

/** "24.11.2026" (local day of a timestamp). */
export const formatDate = (iso: string) => formatDay(dayOf(new Date(iso)));
export const formatTime = (iso: string) => timeFormat.format(new Date(iso));

/** "30.11.2026 14:05" (local time). */
export const formatDateTime = (iso: string) => `${formatDate(iso)} ${formatTime(iso)}`;

/** One-line preview of a description. */
export function snippet(text: string, max = 180): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Remembers the open project, so the app starts there (always on its Board). */
export function rememberProject(projectId: string): void {
  try {
    localStorage.setItem('taskboard:project', projectId);
  } catch {
    // storage unavailable (private mode)
  }
}

/** The project that was open last – the app starts there. */
export function lastProjectId(): string | null {
  try {
    return localStorage.getItem('taskboard:project');
  } catch {
    return null;
  }
}
