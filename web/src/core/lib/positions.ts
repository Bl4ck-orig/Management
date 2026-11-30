import { generateKeyBetween } from 'fractional-indexing';
import type { Item } from './types';

/**
 * Order inside a list is a "fractional index" string per item. Moving an item only rewrites that one
 * item's key (a key between its new neighbours), so a drag & drop is a single tiny update.
 */
export function byPosition(a: Item, b: Item): number {
  if (a.position < b.position) return -1;
  if (a.position > b.position) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** A key sorting between `before` and `after` (null = open end). Never throws. */
export function keyBetween(before: string | null, after: string | null): string {
  // Empty keys come from data created before an order existed: treat them as an open end.
  before ||= null;
  after ||= null;
  // Two devices can produce the same key at the same time; then just go behind `before`.
  if (before !== null && after !== null && before >= after) after = null;
  try {
    return generateKeyBetween(before, after);
  } catch {
    try {
      return generateKeyBetween(before, null);
    } catch {
      return `${before ?? 'a0'}V`;
    }
  }
}
