import type { CSSProperties } from 'react';

/** Muted colors that sit well next to the black/white CODE;BLACK look. */
export const PROJECT_COLORS: readonly { value: string; name: string }[] = [
  { value: '#5b6470', name: 'Schiefer' },
  { value: '#c0392b', name: 'Rot' },
  { value: '#d2693c', name: 'Terrakotta' },
  { value: '#e1ad01', name: 'Senf' },
  { value: '#2e7d4f', name: 'Grün' },
  { value: '#9cbfa7', name: 'Salbei' },
  { value: '#1f6f78', name: 'Petrol' },
  { value: '#2f5fa8', name: 'Blau' },
  { value: '#8ab6d6', name: 'Himmel' },
  { value: '#6a4c93', name: 'Violett' },
  { value: '#a83e6b', name: 'Beere' },
  { value: '#7a5230', name: 'Walnuss' },
];

/** A palette color by name ("Senf" → "#e1ad01"). */
export const paletteColor = (name: string): string => PROJECT_COLORS.find((c) => c.name === name)?.value ?? PROJECT_COLORS[0].value;

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((channel) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const BLACK = '#1d1d1b';
const BLACK_LUMINANCE = luminance(BLACK);

/** White or black text – whichever has the better contrast (WCAG) on the given color. */
export function textOn(hex: string): string {
  const l = luminance(hex);
  const onWhite = 1.05 / (l + 0.05);
  const onBlack = (l + 0.05) / (BLACK_LUMINANCE + 0.05);
  return onWhite >= onBlack ? '#ffffff' : BLACK;
}

/** CSS variables --pc (project color) and --pc-text for an element, or nothing without a color. */
export function colorVars(color: string | null | undefined): CSSProperties | undefined {
  if (!color) return undefined;
  return { '--pc': color, '--pc-text': textOn(color) } as CSSProperties;
}
