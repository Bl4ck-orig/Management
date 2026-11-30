import { PROJECT_COLORS } from '../lib/colors';
import { cx } from '../lib/util';

/**
 * The project palette as a row of color fields, plus one for "no color" (null): projects in the Taskboard,
 * appointments in the Kalender.
 */
export function ColorSwatches({
  value,
  onChange,
  noneLabel = 'Keine Farbe',
}: {
  value: string | null;
  onChange: (color: string | null) => void;
  noneLabel?: string;
}) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Farbe">
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        aria-label={noneLabel}
        title={noneLabel}
        className={cx('swatch', 'swatch-none', value === null && 'is-on')}
        onClick={() => onChange(null)}
      />
      {PROJECT_COLORS.map((color) => (
        <button
          key={color.value}
          type="button"
          role="radio"
          aria-checked={value === color.value}
          aria-label={color.name}
          title={color.name}
          className={cx('swatch', value === color.value && 'is-on')}
          style={{ background: color.value }}
          onClick={() => onChange(color.value)}
        />
      ))}
    </div>
  );
}
