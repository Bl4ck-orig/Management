import { describe, expect, it } from 'vitest';
import { backupName, backupState, formatSize } from './backup';
import type { BackupItem, BackupReport } from './types';

const report: BackupReport = { finishedAt: '2026-12-10T02:30:12Z', overdue: false, problem: null, items: [] };
const item: BackupItem = { name: 'balance', lastOkAt: '2026-12-10T02:30:00Z', size: 61440, error: null, gone: false };

describe('backup', () => {
  it('tells fresh copies from old, failed and gone ones', () => {
    expect(backupState(item, report)).toBe('ok');
    expect(backupState({ ...item, lastOkAt: '2026-12-09T02:30:00Z' }, { ...report, problem: 'Nicht erreichbar' })).toBe('old');
    expect(backupState(item, { ...report, overdue: true })).toBe('old');
    expect(backupState({ ...item, error: 'Beschädigt' }, report)).toBe('error');
    expect(backupState({ ...item, lastOkAt: null }, report)).toBe('error');
    expect(backupState({ ...item, gone: true, error: 'Gibt es nicht mehr' }, report)).toBe('gone');
  });

  it('is still fine when only the upload took long', () => {
    expect(backupState(item, { ...report, finishedAt: '2026-12-10T03:25:00Z' })).toBe('ok');
  });

  it('shows known names and keeps the others', () => {
    expect(backupName('taskboard')).toBe('Taskboard, Kalender, Notes und Management');
    expect(backupName('shop')).toBe('shop');
  });

  it('formats sizes the German way', () => {
    expect(formatSize(1845)).toBe('2 KB');
    expect(formatSize(937984)).toBe('916 KB');
    expect(formatSize(1_300_000)).toBe('1,2 MB');
    expect(formatSize(52_428_800)).toBe('50 MB');
  });
});
