import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject, type TextareaHTMLAttributes } from 'react';
import { dayOf, type Day } from '../lib/dates';
import { productName } from '../lib/hosts';
import type { User } from '../lib/types';
import { cx } from '../lib/util';
import { useStore } from '../store/store';

/** The CODE;BLACK logo, exactly as on the website. */
export function Brand({ large = false }: { large?: boolean }) {
  return (
    <span className={cx('brand', large && 'brand-lg')} role="img" aria-label="CODE;BLACK">
      <span className="brand-code" aria-hidden="true">CODE;</span>
      <span className="brand-black" aria-hidden="true">BLACK</span>
    </span>
  );
}

/** Logo plus product name: "CODE;BLACK | TASKBOARD". */
export function ProductMark({ large = false }: { large?: boolean }) {
  return (
    <span className={cx('product-mark', large && 'product-mark-lg')}>
      <Brand large={large} />
      <span className="product-name">{productName()}</span>
    </span>
  );
}

export function Splash({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <main className="splash">
      <ProductMark large />
      {message && <p>{message}</p>}
      {onRetry && (
        <button type="button" className="btn btn-light" onClick={onRetry}>
          Erneut versuchen
        </button>
      )}
    </main>
  );
}

export function Avatar({ user }: { user: User }) {
  return (
    <span className="avatar" title={`Zuständig: ${user.name}`}>
      {user.initials}
    </span>
  );
}

export function useDocumentTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${productName()}` : `${productName()} · CODE;BLACK`;
  }, [title]);
}

/**
 * Today's date. It switches over right at midnight (a timer set for then), as soon as the page is shown again – a
 * phone that slept through midnight, an app brought back – and, should all that miss, within half a minute.
 */
export function useToday(): Day {
  const [today, setToday] = useState(dayOf);
  useEffect(() => {
    const refresh = () => setToday(dayOf()); // same day → no re-render
    const interval = setInterval(refresh, 30_000);
    let midnight: ReturnType<typeof setTimeout> | undefined;
    const armMidnight = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      midnight = setTimeout(() => {
        refresh();
        armMidnight();
      }, next.getTime() - now.getTime());
    };
    armMidnight();
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearInterval(interval);
      clearTimeout(midnight);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return today;
}

/** Wide screens get the docked sidebar; phones and small tablets a menu drawer. */
export const DESKTOP_QUERY = '(min-width: 900px)';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Closes a popover on outside pointer-down or Escape. */
export function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close, ref]);
}

type AutoTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> & {
  value: string;
  onValueChange: (value: string) => void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
};

/** Textarea that grows with its content. */
export function AutoTextarea({ value, onValueChange, textareaRef, className, ...rest }: AutoTextareaProps) {
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? ownRef;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [value, ref]);

  return (
    <textarea
      ref={ref}
      rows={1}
      className={cx('field', className)}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      {...rest}
    />
  );
}

/** Toasts: rejected changes and "new version available". */
export function Notices() {
  const notice = useStore((s) => s.notice);
  const updateApp = useStore((s) => s.updateApp);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useStore.setState({ notice: null }), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice && !updateApp) return null;
  return (
    <div className="toasts">
      {notice && (
        <div className="toast" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => useStore.setState({ notice: null })}>
            OK
          </button>
        </div>
      )}
      {updateApp && (
        <div className="toast is-update" role="status">
          <span>Neue Version verfügbar.</span>
          <button type="button" onClick={updateApp}>
            Neu laden
          </button>
        </div>
      )}
    </div>
  );
}
