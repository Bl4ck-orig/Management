import { useState, type FormEvent } from 'react';
import { ApiError, NetworkError } from '../lib/api';
import { login } from '../store/sync';
import { ProductMark, useDocumentTitle } from './common';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDocumentTitle('Anmelden');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError('Zu viele Versuche. Bitte warte ein paar Minuten.');
      else if (err instanceof ApiError && err.status === 401) setError('E-Mail oder Passwort ist falsch.');
      else if (err instanceof NetworkError) setError('Keine Verbindung zum Server.');
      else setError('Anmeldung fehlgeschlagen.');
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <div className="login-inner">
        <ProductMark large />
        <h1 className="login-title">Anmelden</h1>
        <form className="login-form" onSubmit={(event) => void submit(event)}>
          <label className="login-field">
            E-Mail
            <input
              type="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="login-field">
            Passwort
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-light" disabled={busy}>
            {busy ? 'Anmelden …' : 'Anmelden'}
          </button>
        </form>
      </div>
    </main>
  );
}
