import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { addDays, daysInMonth, formatDay, formatDayShort, isoWeekday, parseDayInput, parts, WEEKDAYS, type Day } from '../lib/dates';
import { describe, type Freq, type Recurrence } from '../lib/recurrence';
import { cx } from '../lib/util';

/** "31122026" → "31.12.2026" while typing; the dots come by themselves (the phone shows a number pad). */
function withDots(digits: string): string {
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

/**
 * A date typed as numbers (dd.mm.yyyy) – deliberately not the browser's date picker, which shows month names.
 * With `yearOptional` (birthdays) "dd.mm." is enough.
 */
export function DateField({
  value,
  yearKnown = true,
  yearOptional = false,
  onChange,
  label,
}: {
  value: Day | null;
  yearKnown?: boolean;
  yearOptional?: boolean;
  onChange: (day: Day, yearGiven: boolean) => void;
  label: string;
}) {
  const shown = value ? (yearOptional && !yearKnown ? formatDayShort(value) : formatDay(value)) : '';
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);

  // Follow outside changes while not typing.
  useEffect(() => {
    if (!focused) setText(shown);
  }, [shown, focused]);

  const parsed = parseDayInput(text, value ? parts(value).year : new Date().getFullYear());
  const valid = parsed !== null && (parsed.yearGiven || yearOptional);

  return (
    <input
      className={cx('cal-input', 'cal-date', text && !valid && 'is-invalid')}
      value={text}
      inputMode="numeric"
      autoComplete="off"
      placeholder={yearOptional ? 'TT.MM. oder TT.MM.JJJJ' : 'TT.MM.JJJJ'}
      aria-label={label}
      aria-invalid={Boolean(text) && !valid}
      onFocus={() => setFocused(true)}
      onChange={(event) => {
        const raw = event.target.value;
        // Typing the dots yourself works too ("3.12.2026"); anything else is reduced to digits and dotted.
        const next = /^\d{0,2}(\.\d{0,2}(\.\d{0,4})?)?$/.test(raw) ? raw : withDots(raw.replace(/\D/g, '').slice(0, 8));
        setText(next);
        const result = parseDayInput(next, value ? parts(value).year : new Date().getFullYear());
        if (result && (result.yearGiven || yearOptional)) onChange(result.day, result.yearGiven);
      }}
      onBlur={() => {
        setFocused(false);
        if (!valid) setText(shown); // back to the last good date
      }}
    />
  );
}

type Preset = 'none' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom';

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'none', label: 'Nicht wiederholen' },
  { value: 'daily', label: 'Täglich' },
  { value: 'weekly', label: 'Wöchentlich' },
  { value: 'monthly', label: 'Monatlich' },
  { value: 'quarterly', label: 'Quartalsweise' },
  { value: 'yearly', label: 'Jährlich' },
  { value: 'custom', label: 'Benutzerdefiniert …' },
];

const UNITS: { value: Freq; label: string }[] = [
  { value: 'daily', label: 'Tage' },
  { value: 'weekly', label: 'Wochen' },
  { value: 'monthly', label: 'Monate' },
  { value: 'yearly', label: 'Jahre' },
];

function presetOf(rule: Recurrence | null): Preset {
  if (!rule) return 'none';
  if (rule.interval === 1 && rule.freq !== 'monthly') return rule.freq;
  if (rule.freq === 'monthly' && rule.interval === 1) return 'monthly';
  if (rule.freq === 'monthly' && rule.interval === 3) return 'quarterly';
  return 'custom';
}

type MonthMode = 'day' | 'nth' | 'last';

/**
 * Repetition like in Google Calendar: presets for the common cases, "Benutzerdefiniert" for every N days/weeks/
 * months/years, weekdays for weekly rules, day or n-th weekday for monthly ones, and an optional end.
 */
export function RecurrenceEditor({
  value,
  start,
  onChange,
}: {
  value: Recurrence | null;
  start: Day;
  onChange: (rule: Recurrence | null) => void;
}) {
  const id = useId();
  const [custom, setCustom] = useState(presetOf(value) === 'custom');
  const preset = custom && value ? 'custom' : presetOf(value);
  const startWeekday = isoWeekday(start);
  const startDay = parts(start).day;
  const nth = Math.ceil(startDay / 7);
  const isLastWeek = startDay + 7 > daysInMonth(parts(start).year, parts(start).month);

  const keepEnd = (rule: Recurrence): Recurrence => ({ ...rule, until: value?.until ?? null, count: value?.count ?? null });

  const choosePreset = (next: Preset) => {
    setCustom(next === 'custom');
    switch (next) {
      case 'none':
        onChange(null);
        break;
      case 'daily':
      case 'yearly':
        onChange(keepEnd({ freq: next, interval: 1 }));
        break;
      case 'weekly':
        onChange(keepEnd({ freq: 'weekly', interval: 1, weekdays: [startWeekday] }));
        break;
      case 'monthly':
        onChange(keepEnd({ freq: 'monthly', interval: 1 }));
        break;
      case 'quarterly':
        onChange(keepEnd({ freq: 'monthly', interval: 3 }));
        break;
      case 'custom':
        onChange(keepEnd(value ? { ...value, interval: Math.max(2, value.interval) } : { freq: 'weekly', interval: 2, weekdays: [startWeekday] }));
        break;
    }
  };

  const monthMode: MonthMode = value?.nth === -1 ? 'last' : value?.nth ? 'nth' : 'day';
  const setMonthMode = (mode: MonthMode) => {
    if (!value) return;
    const { nth: _n, nthWeekday: _w, monthDay: _d, ...rest } = value;
    onChange(mode === 'day' ? rest : { ...rest, nth: mode === 'last' ? -1 : nth, nthWeekday: startWeekday });
  };

  const toggleWeekday = (day: number) => {
    if (!value) return;
    const current = value.weekdays?.length ? value.weekdays : [startWeekday];
    const next = current.includes(day) ? current.filter((d) => d !== day) : [...current, day].sort((a, b) => a - b);
    if (next.length > 0) onChange({ ...value, weekdays: next });
  };

  const endMode = value?.until ? 'until' : value?.count ? 'count' : 'never';

  return (
    <div className="cal-repeat">
      <span className="select-wrap cal-select">
        <select
          className="select"
          aria-label="Wiederholung"
          value={preset}
          onChange={(event) => choosePreset(event.target.value as Preset)}
        >
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <ChevronDown size={14} aria-hidden="true" />
      </span>

      {value && preset === 'custom' && (
        <div className="cal-repeat-row">
          <label htmlFor={`${id}-n`}>alle</label>
          <input
            id={`${id}-n`}
            className="cal-input cal-number"
            type="number"
            inputMode="numeric"
            min={1}
            max={999}
            value={value.interval}
            onChange={(event) => {
              const n = Math.min(999, Math.max(1, Math.floor(Number(event.target.value) || 1)));
              onChange({ ...value, interval: n });
            }}
          />
          <span className="select-wrap cal-select">
            <select
              className="select"
              aria-label="Einheit"
              value={value.freq}
              onChange={(event) => {
                const freq = event.target.value as Freq;
                onChange(keepEnd({ freq, interval: value.interval, ...(freq === 'weekly' ? { weekdays: [startWeekday] } : {}) }));
              }}
            >
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </span>
        </div>
      )}

      {value?.freq === 'weekly' && (
        <div className="cal-weekdays" role="group" aria-label="Wochentage">
          {WEEKDAYS.map((name, index) => {
            const day = index + 1;
            const on = (value.weekdays?.length ? value.weekdays : [startWeekday]).includes(day);
            return (
              <button key={name} type="button" className={cx('cal-weekday', on && 'is-on')} aria-pressed={on} onClick={() => toggleWeekday(day)}>
                {name}
              </button>
            );
          })}
        </div>
      )}

      {value?.freq === 'monthly' && (
        <div className="seg seg-auto" role="radiogroup" aria-label="Tag im Monat">
          <button type="button" role="radio" aria-checked={monthMode === 'day'} className={cx('seg-btn', monthMode === 'day' && 'is-on')} onClick={() => setMonthMode('day')}>
            am {startDay}.
          </button>
          {nth <= 4 && (
            <button type="button" role="radio" aria-checked={monthMode === 'nth'} className={cx('seg-btn', monthMode === 'nth' && 'is-on')} onClick={() => setMonthMode('nth')}>
              am {nth}. {WEEKDAYS[startWeekday - 1]}
            </button>
          )}
          {isLastWeek && (
            <button type="button" role="radio" aria-checked={monthMode === 'last'} className={cx('seg-btn', monthMode === 'last' && 'is-on')} onClick={() => setMonthMode('last')}>
              am letzten {WEEKDAYS[startWeekday - 1]}
            </button>
          )}
        </div>
      )}

      {value && (
        <div className="cal-repeat-row">
          <span className="select-wrap cal-select">
            <select
              className="select"
              aria-label="Ende"
              value={endMode}
              onChange={(event) => {
                const mode = event.target.value;
                const { until: _u, count: _c, ...rest } = value;
                if (mode === 'until') onChange({ ...rest, until: addDays(start, 365) });
                else if (mode === 'count') onChange({ ...rest, count: 10 });
                else onChange(rest);
              }}
            >
              <option value="never">Endet nie</option>
              <option value="until">Endet am</option>
              <option value="count">Endet nach</option>
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </span>
          {endMode === 'until' && value.until && (
            <DateField label="Endet am" value={value.until} onChange={(day) => onChange({ ...value, until: day })} />
          )}
          {endMode === 'count' && (
            <>
              <input
                className="cal-input cal-number"
                type="number"
                inputMode="numeric"
                min={1}
                max={1000}
                aria-label="Anzahl"
                value={value.count ?? 10}
                onChange={(event) => {
                  const n = Math.min(1000, Math.max(1, Math.floor(Number(event.target.value) || 1)));
                  onChange({ ...value, count: n });
                }}
              />
              <span>Mal</span>
            </>
          )}
        </div>
      )}

      {value && <p className="cal-hint">{describe(value, start)}</p>}
    </div>
  );
}
