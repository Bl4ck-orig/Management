import { useEffect, useRef } from 'react';

export type SwipeDirection = 'left' | 'right';

/** Where a page swipe must not count: typing, the open item sheet, the drawer (it has its own). */
export const IGNORE_SWIPE = 'input, textarea, select, [contenteditable="true"], .sheet-backdrop, .drawer-backdrop';

const MIN_DISTANCE = 60; // px sideways
const MAX_DURATION = 600; // ms – slower is reading/scrolling, not a swipe
const LONG_PRESS = 200; // ms without moving: that's the start of a drag (cards), not a swipe

/**
 * Horizontal swipes anywhere on the page (touch only). `direction` is where the finger moved:
 * "right" = finger from left to right. Vertical scrolling stays untouched (passive listeners, no preventDefault).
 */
export function useSwipe(enabled: boolean, onSwipe: (direction: SwipeDirection) => void, ignore = IGNORE_SWIPE) {
  const handler = useRef(onSwipe);
  useEffect(() => {
    handler.current = onSwipe;
  });

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number; time: number; moved: boolean } | null = null;

    const onStart = (event: TouchEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      start =
        event.touches.length === 1 && !target?.closest(ignore)
          ? { x: event.touches[0].clientX, y: event.touches[0].clientY, time: event.timeStamp, moved: false }
          : null;
    };
    const onMove = (event: TouchEvent) => {
      if (!start || start.moved) return;
      const touch = event.touches[0];
      if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) < 10) return;
      // Held still first, then moved: a long-press drag of a card.
      if (event.timeStamp - start.time > LONG_PRESS) start = null;
      else start.moved = true;
    };
    const onEnd = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const quick = event.timeStamp - start.time < MAX_DURATION;
      start = null;
      if (quick && Math.abs(dx) >= MIN_DISTANCE && Math.abs(dx) > 2 * Math.abs(dy)) handler.current(dx > 0 ? 'right' : 'left');
    };
    const onCancel = () => {
      start = null;
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, [enabled, ignore]);
}
