import { CalendarDays, KeyRound, LayoutGrid, LogOut, NotebookPen, Settings2, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { appUrl, type AppKind } from '../lib/hosts';
import type { AndroidRelease } from '../lib/types';
import { useStore } from '../store/store';
import { logout } from '../store/sync';
import { ChangePasswordDialog } from './ChangePassword';
import { useDismiss } from './common';

const UA = typeof navigator === 'undefined' ? '' : navigator.userAgent;

/** Running inside one of the Android apps (their browser adds this to the user agent). */
export const IN_APP = /TaskboardApp\/|KalenderApp\/|NotesApp\//.test(UA);
export const IN_KALENDER_APP = /KalenderApp\//.test(UA);

/** Only Android browsers get the app downloads – not the apps themselves (their browser can't install APKs). */
const OFFER_ANDROID_APPS = /Android/i.test(UA) && !IN_APP;

/** To another app: its own address (full page load; the login is shared). */
function SwitchLink({ href, onClick, children }: { href: string; onClick: () => void; children: ReactNode }) {
  return (
    <a href={href} role="menuitem" className="menu-item" onClick={onClick}>
      {children}
    </a>
  );
}

/** The downloads on the server (/api/app/{name}) and the file name each one is saved as. */
const APPS = [
  { name: 'android', label: 'Taskboard-App laden', file: 'Taskboard.apk' },
  { name: 'kalender', label: 'Kalender-App laden', file: 'Kalender.apk' },
  { name: 'notes', label: 'Notes-App laden', file: 'Notes.apk' },
] as const;

/**
 * The account button with its menu: switch between Taskboard, Kalender, Notes and Management, app downloads, password,
 * sign out.
 * `children` adds app-specific entries (e.g. the calendar's reminder settings).
 */
export function AccountMenu({ current, children }: { current: AppKind; children?: ReactNode }) {
  const me = useStore((s) => s.me);
  const [open, setOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [releases, setReleases] = useState<Record<string, AndroidRelease>>({});
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, ref);

  // Ask only when the menu opens: which apps can be downloaded, and how big they are.
  useEffect(() => {
    if (!open || !OFFER_ANDROID_APPS) return;
    let current = true;
    for (const app of APPS) {
      api<AndroidRelease>('GET', `/api/app/${app.name}`).then(
        (release) => current && setReleases((all) => ({ ...all, [app.name]: release })),
        () => undefined,
      );
    }
    return () => {
      current = false;
    };
  }, [open]);

  if (!me) return null;

  const onLogout = async () => {
    const pending = useStore.getState().pending.length;
    if (
      pending > 0 &&
      !window.confirm(`${pending} Änderung(en) sind noch nicht gespeichert und gehen beim Abmelden verloren. Trotzdem abmelden?`)
    ) {
      return;
    }
    await logout();
  };

  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="avatar-btn"
        aria-label={`Konto: ${me.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {me.initials}
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <div className="menu-head">
            <strong>{me.name}</strong>
            <span>{me.email}</span>
          </div>
          {children}
          {/* In the phone apps each one stays on its own; in the browser you can switch. Management: admins only. */}
          {!IN_APP && (
            <>
              {current !== 'taskboard' && (
                <SwitchLink href={appUrl('taskboard')} onClick={close}>
                  <LayoutGrid size={16} aria-hidden="true" /> Taskboard
                </SwitchLink>
              )}
              {current !== 'kalender' && (
                <SwitchLink href={appUrl('kalender')} onClick={close}>
                  <CalendarDays size={16} aria-hidden="true" /> Kalender
                </SwitchLink>
              )}
              {current !== 'notes' && (
                <SwitchLink href={appUrl('notes')} onClick={close}>
                  <NotebookPen size={16} aria-hidden="true" /> Notes
                </SwitchLink>
              )}
              {current !== 'management' && me.role === 'admin' && (
                <SwitchLink href={appUrl('management')} onClick={close}>
                  <Settings2 size={16} aria-hidden="true" /> Management
                </SwitchLink>
              )}
            </>
          )}
          {APPS.map((app) => {
            const release = releases[app.name];
            return (
              release && (
                <a
                  key={app.name}
                  role="menuitem"
                  className="menu-item"
                  href={`/api/app/${app.name}/download`}
                  download={app.file}
                  onClick={close}
                >
                  <Smartphone size={16} aria-hidden="true" /> {app.label}
                  <span className="menu-item-meta">{Math.max(1, Math.round(release.size / 1_000_000))} MB</span>
                </a>
              )
            );
          })}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              setChangingPassword(true);
            }}
          >
            <KeyRound size={16} aria-hidden="true" /> Passwort ändern
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => void onLogout()}>
            <LogOut size={16} aria-hidden="true" /> Abmelden
          </button>
        </div>
      )}
      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
    </div>
  );
}
