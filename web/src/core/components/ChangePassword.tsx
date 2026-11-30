import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, NetworkError } from '../lib/api';
import { useStore } from '../store/store';
import { changePassword, logout } from '../store/sync';
import { ProductMark, useDocumentTitle } from './common';

const MIN_LENGTH = 10;

/** Current password, new one twice. Used in the account menu and for the forced change after a start password. */
function PasswordForm({ forced, onDone }: { forced: boolean; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem =
    next.length > 0 && next.length < MIN_LENGTH
      ? `Mindestens ${MIN_LENGTH} Zeichen.`
      : repeat.length > 0 && repeat !== next
        ? 'Die beiden neuen Passwörter sind nicht gleich.'
        : null;
  const ready = current.length > 0 && next.length >= MIN_LENGTH && next === repeat;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError('Zu viele Versuche. Bitte warte ein paar Minuten.');
      else if (err instanceof ApiError) setError(err.message);
      else if (err instanceof NetworkError) setError('Keine Verbindung zum Server.');
      else setError('Das Passwort konnte nicht geändert werden.');
      setBusy(false);
    }
  };

  return (
    <form className="login-form" onSubmit={(event) => void submit(event)}>
      <label className="login-field">
        {forced ? 'Startpasswort' : 'Aktuelles Passwort'}
        <input
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </label>
      <label className="login-field">
        Neues Passwort
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_LENGTH}
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
      </label>
      <label className="login-field">
        Neues Passwort wiederholen
        <input
          type="password"
          autoComplete="new-password"
          required
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        />
      </label>
      {(error ?? problem) && (
        <p className="form-error" role="alert">
          {error ?? problem}
        </p>
      )}
      <button type="submit" className="btn btn-light" disabled={!ready || busy}>
        {busy ? 'Speichert …' : 'Passwort ändern'}
      </button>
    </form>
  );
}

/** After signing in with a start password: nothing else until there is an own password (the server enforces it too). */
export function ChangePasswordScreen() {
  const name = useStore((s) => s.me?.name);
  useDocumentTitle('Neues Passwort');
  return (
    <main className="login">
      <div className="login-inner">
        <ProductMark large />
        <h1 className="login-title">Eigenes Passwort festlegen</h1>
        <p className="login-note">
          Hallo {name}, du hast dich mit einem Startpasswort angemeldet. Bitte leg jetzt dein eigenes fest – mindestens {MIN_LENGTH}{' '}
          Zeichen. Danach geht es direkt weiter.
        </p>
        <PasswordForm forced onDone={() => undefined} />
        <button type="button" className="login-link" onClick={() => void logout()}>
          Abmelden
        </button>
      </div>
    </main>
  );
}

/** Account menu → "Passwort ändern". Other devices are signed out afterwards; this one stays signed in. */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [done, setDone] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal login" role="dialog" aria-modal="true" aria-label="Passwort ändern">
        <button type="button" className="modal-close" aria-label="Schließen" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
        <div className="login-inner">
          <h1 className="login-title">Passwort ändern</h1>
          {done ? (
            <>
              <p className="login-note">Erledigt. Deine anderen Geräte wurden abgemeldet – dort meldest du dich mit dem neuen Passwort an.</p>
              <button type="button" className="btn btn-light" onClick={onClose}>
                Fertig
              </button>
            </>
          ) : (
            <PasswordForm forced={false} onDone={() => setDone(true)} />
          )}
        </div>
      </div>
    </div>
  );
}
