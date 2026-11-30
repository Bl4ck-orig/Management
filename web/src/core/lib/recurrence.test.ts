import { describe as group, expect, it } from 'vitest';
import cases from './recurrence-cases.json';
import { formatDay, isoWeek, parseDayInput } from './dates';
import { describe, nextOccurrence, occurrences, type Recurrence } from './recurrence';

// Same cases as tests/Taskboard.Server.Tests/RecurrenceTests.cs – the calendar must show what the server reminds of.
group('occurrences (shared cases with the server)', () => {
  for (const c of cases as Array<{ name: string; start: string; rule: Recurrence | null; from: string; to: string; skipped: string[]; expected: string[] }>) {
    it(c.name, () => {
      expect(occurrences(c.start, c.rule, c.from, c.to, new Set(c.skipped))).toEqual(c.expected);
    });
  }
});

group('dates', () => {
  it('formats with numbers only', () => {
    expect(formatDay('2026-11-30')).toBe('30.11.2026');
  });

  it('knows ISO calendar weeks', () => {
    expect(isoWeek('2026-11-30')).toBe(49);
    expect(isoWeek('2027-01-01')).toBe(53); // Friday – still week 53 of 2026
    expect(isoWeek('2027-01-04')).toBe(1);
  });

  it('reads typed dates', () => {
    expect(parseDayInput('3.12.2026', 2026)).toEqual({ day: '2026-12-03', yearGiven: true });
    expect(parseDayInput('03.12.26', 2026)).toEqual({ day: '2026-12-03', yearGiven: true });
    expect(parseDayInput('03122026', 2026)).toEqual({ day: '2026-12-03', yearGiven: true });
    expect(parseDayInput('3.12.', 2027)).toEqual({ day: '2027-12-03', yearGiven: false });
    expect(parseDayInput('31.02.2026', 2026)).toBeNull();
    expect(parseDayInput('Dezember', 2026)).toBeNull();
  });
});

group('describe', () => {
  it('speaks in numbers', () => {
    expect(describe({ freq: 'weekly', interval: 1 }, '2026-12-03')).toBe('wöchentlich Do');
    expect(describe({ freq: 'monthly', interval: 1 }, '2026-12-01')).toBe('monatlich am 1.');
    expect(describe({ freq: 'monthly', interval: 3 }, '2027-01-05')).toBe('quartalsweise am 5.');
    expect(describe({ freq: 'monthly', interval: 1, nth: -1, nthWeekday: 5 }, '2026-11-27')).toBe('monatlich am letzten Fr');
    expect(describe({ freq: 'yearly', interval: 1 }, '2026-12-03')).toBe('jährlich am 03.12.');
    expect(describe({ freq: 'weekly', interval: 2, until: '2027-06-30' }, '2026-12-03')).toBe('alle 2 Wochen Do bis 30.06.2027');
  });

  it('finds the next round', () => {
    expect(nextOccurrence('1990-05-17', { freq: 'yearly', interval: 1 }, '2026-11-30')).toBe('2027-05-17');
    expect(nextOccurrence('2026-12-01', { freq: 'daily', interval: 1, count: 2 }, '2026-12-05')).toBeNull();
  });
});
