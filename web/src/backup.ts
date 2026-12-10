import type { BackupItem, BackupReport } from './types';

/** The databases by the names people know them by; a new app's database shows its file name until it is added here. */
const NAMES: Record<string, string> = {
  taskboard: 'Taskboard, Kalender, Notes und Management',
  balance: 'Balance',
  'server-einstellungen': 'Server-Einstellungen',
};

export const backupName = (name: string) => NAMES[name] ?? name;

export type BackupState = 'ok' | 'old' | 'error' | 'gone';

export const STATE_LABELS: Record<BackupState, string> = {
  ok: 'Gesichert',
  old: 'Veraltet',
  error: 'Fehler',
  gone: 'Nicht mehr vorhanden',
};

const HALF_A_DAY = 12 * 60 * 60 * 1000;

/** "Veraltet": there is a copy on the Storage Box, but the last night didn't add a newer one. */
export function backupState(item: BackupItem, report: BackupReport): BackupState {
  if (item.gone) return 'gone';
  if (item.error || !item.lastOkAt) return 'error';
  const age = Date.parse(report.finishedAt) - Date.parse(item.lastOkAt);
  return report.overdue || age > HALF_A_DAY ? 'old' : 'ok';
}

/** "916 KB", "1,2 MB" */
export function formatSize(bytes: number): string {
  const [value, unit] = bytes < 1024 * 1024 ? [Math.max(1, Math.round(bytes / 1024)), 'KB'] : [bytes / 1024 / 1024, 'MB'];
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}
