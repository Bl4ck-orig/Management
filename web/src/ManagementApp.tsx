import { DatabaseBackup, KeyRound, Plus, RefreshCw, ShieldCheck, Users, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { AccountMenu } from './core/components/AccountMenu';
import { Brand, Notices, useDocumentTitle } from './core/components/common';
import { ApiError } from './core/lib/api';
import { appUrl } from './core/lib/hosts';
import type { Role } from './core/lib/types';
import type { AdminUser, BackupReport, LoginAttempt } from './types';
import { cx, formatDateTime } from './core/lib/util';
import { useStore } from './core/store/store';
import {
  createUser,
  deleteUser,
  describeDevice,
  generatePassword,
  getBackup,
  listAttempts,
  listUsers,
  RESULT_LABELS,
  ROLE_LABELS,
  setStartPassword,
  updateUser,
} from './api';
import { backupName, backupState, formatSize, STATE_LABELS, type BackupState } from './backup';
import './management.css';

type Section = 'benutzer' | 'anmeldeversuche' | 'sicherung';

const AREAS: { title: string; sections: { id: Section; label: string; icon: typeof Users }[] }[] = [
  {
    title: 'Konten',
    sections: [
      { id: 'benutzer', label: 'Benutzer', icon: Users },
      { id: 'anmeldeversuche', label: 'Anmeldeversuche', icon: ShieldCheck },
    ],
  },
  { title: 'Server', sections: [{ id: 'sicherung', label: 'Sicherung', icon: DatabaseBackup }] },
];

const SECTIONS = AREAS.flatMap((area) => area.sections);

const sectionFromHash = (): Section => SECTIONS.find((s) => window.location.hash === `#${s.id}`)?.id ?? 'benutzer';

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : 'Keine Verbindung zum Server.');
const say = (notice: string) => useStore.setState({ notice });

/**
 * Management (management.code-black.net, browser only, admins only): the company's accounts ("Konten") and how the
 * server is doing ("Server"). More areas (teams, rights, …) will join the navigation on the left.
 */
export function ManagementApp() {
  const me = useStore((s) => s.me);
  const [section, setSection] = useState<Section>(sectionFromHash);
  useDocumentTitle(SECTIONS.find((s) => s.id === section)?.label);

  const go = (next: Section) => {
    setSection(next);
    history.replaceState(history.state, '', `#${next}`);
  };

  return (
    <div className="app mgmt">
      <header className="topbar">
        <div className="topbar-inner mgmt-topbar">
          <div className="topbar-brand">
            <Brand />
            <span className="product-name">Management</span>
          </div>
          <div className="topbar-right">
            <AccountMenu current="management" />
          </div>
        </div>
      </header>

      {/* The role arrives with the first answer from the server (older offline copies don't know it yet). */}
      {me?.role === undefined ? null : me.role !== 'admin' ? (
        <NoAccess />
      ) : (
        <div className="mgmt-body">
          <nav className="mgmt-nav" aria-label="Bereiche">
            {AREAS.map(({ title, sections }) => (
              <Fragment key={title}>
                <span className="mgmt-nav-title">{title}</span>
                {sections.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={cx('mgmt-nav-item', section === id && 'is-active')}
                    aria-current={section === id ? 'page' : undefined}
                    onClick={() => go(id)}
                  >
                    <Icon size={16} aria-hidden="true" /> {label}
                  </button>
                ))}
              </Fragment>
            ))}
          </nav>
          <main className="mgmt-main">
            {section === 'benutzer' && <UsersSection />}
            {section === 'anmeldeversuche' && <AttemptsSection />}
            {section === 'sicherung' && <BackupSection />}
          </main>
        </div>
      )}
      <Notices />
    </div>
  );
}

function NoAccess() {
  return (
    <main className="mgmt-empty">
      <h1>Kein Zugriff</h1>
      <p>Management ist nur für Admins.</p>
      <p>
        <a href={appUrl('taskboard')}>Zum Taskboard</a> · <a href={appUrl('kalender')}>Zum Kalender</a>
      </p>
    </main>
  );
}

// ---------- Benutzer ----------

function UsersSection() {
  const me = useStore((s) => s.me);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | 'new' | null>(null);

  const reload = useCallback(async () => {
    try {
      setUsers(await listUsers());
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const selected = users?.find((u) => u.id === open);

  return (
    <section className="mgmt-section" aria-label="Benutzer">
      <header className="mgmt-head">
        <h1>
          Benutzer {users && <span className="mgmt-count">{users.length}</span>}
        </h1>
        <button type="button" className="btn btn-sm" onClick={() => setOpen('new')}>
          <Plus size={15} aria-hidden="true" /> Benutzer anlegen
        </button>
      </header>

      {error && <p className="mgmt-error">{error}</p>}
      {users === null && !error && <p className="mgmt-muted">Lädt …</p>}
      {users && (
        <div className="mgmt-table mgmt-users" role="table" aria-label="Benutzer">
          <div className="mgmt-row mgmt-row-head" role="row">
            <span role="columnheader">Name</span>
            <span role="columnheader">E-Mail</span>
            <span role="columnheader">Rolle</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Letzte Anmeldung</span>
          </div>
          {users.map((user) => (
            <button key={user.id} type="button" className="mgmt-row" role="row" onClick={() => setOpen(user.id)}>
              <span className="mgmt-name" role="cell">
                <span className="avatar">{user.initials}</span>
                <span>
                  {user.name}
                  {user.id === me?.id && <span className="mgmt-you">Du</span>}
                </span>
              </span>
              <span className="mgmt-cell-muted" role="cell">
                {user.email}
              </span>
              <span role="cell">{ROLE_LABELS[user.role]}</span>
              <span role="cell">
                <StatusBadge user={user} />
              </span>
              <span className="mgmt-cell-muted" role="cell">
                {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'noch nie'}
              </span>
            </button>
          ))}
        </div>
      )}

      {open === 'new' && <CreateUserPanel onClose={() => setOpen(null)} onCreated={reload} />}
      {selected && <UserPanel key={selected.id} user={selected} isMe={selected.id === me?.id} onClose={() => setOpen(null)} onChanged={reload} />}
    </section>
  );
}

function StatusBadge({ user }: { user: AdminUser }) {
  if (user.disabled) return <span className="badge is-off">Deaktiviert</span>;
  if (user.mustChangePassword) return <span className="badge is-pending">Startpasswort</span>;
  return <span className="badge is-ok">Aktiv</span>;
}

/** Side panel like the Taskboard's item view. */
function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="sheet mgmt-panel" role="dialog" aria-modal="true" aria-label={title}>
        <header className="sheet-head">
          <span className="eyebrow">{title}</span>
          <button type="button" className="icon-btn" aria-label="Schließen" onClick={onClose}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

function RoleChoice({ value, onChange, disabled = false }: { value: Role; onChange: (role: Role) => void; disabled?: boolean }) {
  return (
    <div className="seg seg-auto" role="radiogroup" aria-label="Rolle">
      {(['member', 'admin'] as const).map((role) => (
        <button
          key={role}
          type="button"
          role="radio"
          aria-checked={value === role}
          disabled={disabled}
          className={cx('seg-btn', value === role && 'is-on')}
          onClick={() => value !== role && onChange(role)}
        >
          {ROLE_LABELS[role]}
        </button>
      ))}
    </div>
  );
}

/** What to send the new person: where to sign in, with which e-mail and start password. */
function credentialsText(email: string, password: string) {
  return [
    `Taskboard: ${appUrl('taskboard')}`,
    `Kalender: ${appUrl('kalender')}`,
    `E-Mail: ${email}`,
    `Startpasswort: ${password}`,
    'Beim ersten Anmelden legst du ein eigenes Passwort fest.',
  ].join('\n');
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mgmt-copy">
      <pre>{text}</pre>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => setCopied(true));
        }}
      >
        {copied ? 'Kopiert' : 'Kopieren'}
      </button>
    </div>
  );
}

function PasswordInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="mgmt-password">
      <input
        className="cal-input"
        value={value}
        spellCheck={false}
        autoComplete="off"
        aria-label="Startpasswort"
        onChange={(event) => onChange(event.target.value)}
      />
      <button type="button" className="icon-btn" title="Neu erzeugen" aria-label="Neues Startpasswort erzeugen" onClick={() => onChange(generatePassword())}>
        <RefreshCw size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function CreateUserPanel({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [password, setPassword] = useState(generatePassword);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AdminUser | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await createUser({ name, email, role, password });
      setCreated(user);
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Panel title="Benutzer angelegt" onClose={onClose}>
        <p className="mgmt-lead">
          <strong>{created.name}</strong> kann sich jetzt anmelden. Gib diese Zugangsdaten weiter – das Startpasswort wird hier nicht noch einmal angezeigt.
        </p>
        <CopyBox text={credentialsText(created.email, password)} />
        <div className="mgmt-actions">
          <button type="button" className="btn" onClick={onClose}>
            Fertig
          </button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Benutzer anlegen" onClose={onClose}>
      <form className="mgmt-form" onSubmit={(event) => void submit(event)}>
        <label className="mgmt-field">
          <span>Name</span>
          <input className="cal-input" value={name} required autoFocus maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="mgmt-field">
          <span>E-Mail (zum Anmelden)</span>
          <input className="cal-input" type="email" value={email} required maxLength={254} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <div className="mgmt-field">
          <span>Rolle</span>
          <RoleChoice value={role} onChange={setRole} />
          <p className="cal-hint">Admins können Management öffnen und Konten verwalten.</p>
        </div>
        <div className="mgmt-field">
          <span>Startpasswort</span>
          <PasswordInput value={password} onChange={setPassword} />
          <p className="cal-hint">Mindestens 10 Zeichen. Beim ersten Anmelden muss ein eigenes Passwort gesetzt werden.</p>
        </div>
        {error && <p className="mgmt-error">{error}</p>}
        <div className="mgmt-actions">
          <button type="submit" className="btn" disabled={busy || !name.trim() || !email.trim() || password.length < 10}>
            {busy ? 'Legt an …' : 'Anlegen'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function UserPanel({ user, isMe, onClose, onChanged }: { user: AdminUser; isMe: boolean; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [busy, setBusy] = useState(false);
  const [newPassword, setNewPassword] = useState<string | null>(null);
  const [passwordSet, setPasswordSet] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [attempts, setAttempts] = useState<LoginAttempt[] | null>(null);

  useEffect(() => {
    listAttempts({ userId: user.id, limit: 8 }).then(setAttempts, () => setAttempts([]));
  }, [user.id]);

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      onChanged();
      if (done) say(done);
      return true;
    } catch (err) {
      say(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const dirty = name.trim() !== user.name || email.trim().toLowerCase() !== user.email;

  return (
    <Panel title={isMe ? `${user.name} (du)` : user.name} onClose={onClose}>
      <form
        className="mgmt-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => updateUser(user.id, { name: name.trim(), email: email.trim() }), 'Gespeichert.');
        }}
      >
        <label className="mgmt-field">
          <span>Name</span>
          <input className="cal-input" value={name} required maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="mgmt-field">
          <span>E-Mail (zum Anmelden)</span>
          <input className="cal-input" type="email" value={email} required maxLength={254} onChange={(event) => setEmail(event.target.value)} />
        </label>
        {dirty && (
          <div className="mgmt-actions">
            <p className="cal-hint">{email.trim().toLowerCase() !== user.email ? 'Eine neue E-Mail meldet die Person überall ab.' : ''}</p>
            <button type="submit" className="btn btn-sm" disabled={busy}>
              Speichern
            </button>
          </div>
        )}
      </form>

      <div className="mgmt-field">
        <span>Rolle</span>
        <RoleChoice
          value={user.role}
          disabled={busy}
          onChange={(role) => void run(() => updateUser(user.id, { role }), `${user.name} ist jetzt ${ROLE_LABELS[role]}.`)}
        />
      </div>

      <div className="mgmt-field">
        <span>Status</span>
        <div className="mgmt-inline">
          <StatusBadge user={user} />
          {!isMe &&
            (user.disabled ? (
              <button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={() => void run(() => updateUser(user.id, { disabled: false }), 'Wieder aktiv.')}>
                Aktivieren
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-quiet"
                disabled={busy}
                onClick={() => void run(() => updateUser(user.id, { disabled: true }), `${user.name} ist deaktiviert und überall abgemeldet.`)}
              >
                Deaktivieren
              </button>
            ))}
        </div>
        <p className="cal-hint">{isMe ? 'Dich selbst kannst du nicht deaktivieren.' : 'Deaktiviert: Anmelden geht nicht mehr, laufende Sitzungen enden sofort.'}</p>
      </div>

      <div className="mgmt-field">
        <span>Passwort</span>
        {passwordSet ? (
          <>
            <p className="mgmt-lead">Neues Startpasswort gesetzt – {user.name} wurde überall abgemeldet. Gib es weiter:</p>
            <CopyBox text={credentialsText(user.email, passwordSet)} />
          </>
        ) : newPassword === null ? (
          <div className="mgmt-inline">
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => setNewPassword(generatePassword())}>
              <KeyRound size={14} aria-hidden="true" /> Neues Startpasswort vergeben
            </button>
          </div>
        ) : (
          <>
            <PasswordInput value={newPassword} onChange={setNewPassword} />
            <div className="mgmt-inline">
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || newPassword.length < 10}
                onClick={() =>
                  void run(() => setStartPassword(user.id, newPassword)).then((ok) => {
                    if (ok) setPasswordSet(newPassword);
                  })
                }
              >
                Setzen
              </button>
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => setNewPassword(null)}>
                Abbrechen
              </button>
            </div>
            <p className="cal-hint">Die Person wird überall abgemeldet und muss beim nächsten Anmelden ein eigenes Passwort festlegen.</p>
          </>
        )}
      </div>

      <dl className="sheet-meta">
        <dt>Angelegt</dt>
        <dd>{formatDateTime(user.createdAt)}</dd>
        <dt>Letzte Anmeldung</dt>
        <dd>{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'noch nie'}</dd>
      </dl>

      <div className="mgmt-field">
        <span>Letzte Anmeldeversuche</span>
        {attempts === null ? (
          <p className="mgmt-muted">Lädt …</p>
        ) : attempts.length === 0 ? (
          <p className="mgmt-muted">Noch keine.</p>
        ) : (
          <ul className="mgmt-mini">
            {attempts.map((a) => (
              <li key={a.id}>
                <span>{formatDateTime(a.at)}</span>
                <ResultBadge result={a.result} />
                <span className="mgmt-cell-muted">
                  {[describeDevice(a.userAgent), a.location].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!isMe && (
        <div className="mgmt-danger">
          {confirmDelete ? (
            <>
              <p>
                <strong>{user.name} endgültig löschen?</strong> Name, E-Mail und Passwort werden entfernt, ebenso private Termine und
                Geburtstage. Items bleiben und zeigen „Ehemaliger Benutzer“; zugewiesene Items werden frei. Das lässt sich nicht
                rückgängig machen.
              </p>
              <div className="mgmt-inline">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={busy}
                  onClick={() =>
                    void run(() => deleteUser(user.id), `${user.name} wurde gelöscht.`).then((ok) => {
                      if (ok) onClose();
                    })
                  }
                >
                  Endgültig löschen
                </button>
                <button type="button" className="btn btn-sm btn-quiet" onClick={() => setConfirmDelete(false)}>
                  Abbrechen
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => setConfirmDelete(true)}>
              Benutzer löschen …
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}

// ---------- Anmeldeversuche ----------

function ResultBadge({ result }: { result: LoginAttempt['result'] }) {
  return <span className={cx('badge', result === 'success' ? 'is-ok' : result === 'blocked' ? 'is-alarm' : 'is-off')}>{RESULT_LABELS[result]}</span>;
}

function AttemptsSection() {
  const [failedOnly, setFailedOnly] = useState(false);
  const [attempts, setAttempts] = useState<LoginAttempt[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setAttempts(await listAttempts({ failed: failedOnly, limit: 300 }));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [failedOnly]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <section className="mgmt-section" aria-label="Anmeldeversuche">
      <header className="mgmt-head">
        <h1>Anmeldeversuche</h1>
        <div className="mgmt-inline">
          <div className="seg seg-auto mgmt-filter" role="radiogroup" aria-label="Filter">
            <button type="button" role="radio" aria-checked={!failedOnly} className={cx('seg-btn', !failedOnly && 'is-on')} onClick={() => setFailedOnly(false)}>
              Alle
            </button>
            <button type="button" role="radio" aria-checked={failedOnly} className={cx('seg-btn', failedOnly && 'is-on')} onClick={() => setFailedOnly(true)}>
              Fehlgeschlagen
            </button>
          </div>
          <button type="button" className="icon-btn" aria-label="Aktualisieren" title="Aktualisieren" onClick={() => void reload()}>
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      <p className="mgmt-muted mgmt-note">
        Die letzten 90 Tage. Nach 10 Versuchen in 5 Minuten wird eine IP-Adresse für den Rest der 5 Minuten gesperrt; gesperrte Versuche
        stehen höchstens einmal pro Minute hier. Der Ort ist ungefähr (Stadt oder Region, im Mobilfunk oft gröber) und wird auf dem
        Server nachgeschlagen –{' '}
        <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">
          IP Geolocation by DB-IP
        </a>
        .
      </p>

      {error && <p className="mgmt-error">{error}</p>}
      {attempts === null && !error && <p className="mgmt-muted">Lädt …</p>}
      {attempts?.length === 0 && <p className="mgmt-muted">Keine Einträge.</p>}
      {attempts && attempts.length > 0 && (
        <div className="mgmt-table mgmt-attempts" role="table" aria-label="Anmeldeversuche">
          <div className="mgmt-row mgmt-row-head" role="row">
            <span role="columnheader">Zeit</span>
            <span role="columnheader">Ergebnis</span>
            <span role="columnheader">E-Mail</span>
            <span role="columnheader">Ort · IP-Adresse</span>
            <span role="columnheader">Gerät</span>
          </div>
          {attempts.map((a) => (
            <div key={a.id} className="mgmt-row" role="row">
              <span role="cell">{formatDateTime(a.at)}</span>
              <span role="cell">
                <ResultBadge result={a.result} />
              </span>
              <span role="cell" className="mgmt-email">
                {a.email || '–'}
                {a.userName && a.userName !== a.email && <span className="mgmt-cell-muted"> · {a.userName}</span>}
              </span>
              <span role="cell" className="mgmt-where" title={[a.location, a.ip].filter(Boolean).join(' · ')}>
                <span>{a.location || 'Ort unbekannt'}</span>
                <span className="mgmt-cell-muted mgmt-mono">{a.ip || '–'}</span>
              </span>
              <span role="cell" className="mgmt-cell-muted" title={a.userAgent}>
                {describeDevice(a.userAgent)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------- Sicherung ----------

const STATE_BADGES: Record<BackupState, string> = { ok: 'is-ok', old: 'is-pending', error: 'is-alarm', gone: 'is-off' };

function BackupSection() {
  const [report, setReport] = useState<BackupReport | null>();
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setReport(await getBackup());
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <section className="mgmt-section" aria-label="Sicherung">
      <header className="mgmt-head">
        <h1>Sicherung</h1>
        <button type="button" className="icon-btn" aria-label="Aktualisieren" title="Aktualisieren" onClick={() => void reload()}>
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </header>
      <p className="mgmt-muted mgmt-note">
        Jede Nacht um 03:30 Uhr legt der Server von jeder Datenbank eine Kopie auf der Storage Box ab, im Ordner „server-backup“. Ältere
        Kopien bleiben dort liegen. Klappt es nicht, kommt morgens eine Benachrichtigung über die Kalender-App.
      </p>

      {error && <p className="mgmt-error">{error}</p>}
      {report?.problem && <p className="mgmt-error">{report.problem}</p>}
      {report === undefined && !error && <p className="mgmt-muted">Lädt …</p>}
      {report === null && <p className="mgmt-muted">Auf diesem Server ist noch kein Backup eingerichtet.</p>}
      {report && report.items.length > 0 && (
        <div className="mgmt-table mgmt-backup" role="table" aria-label="Sicherung">
          <div className="mgmt-row mgmt-row-head" role="row">
            <span role="columnheader">Datenbank</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Letzte Kopie</span>
            <span role="columnheader">Größe</span>
          </div>
          {report.items.map((item) => {
            const state = backupState(item, report);
            return (
              <div key={item.name} className="mgmt-row" role="row">
                <span role="cell" className="mgmt-backup-name">
                  {backupName(item.name)}
                  {item.error && <span className="mgmt-cell-muted">{item.error}</span>}
                </span>
                <span role="cell">
                  <span className={cx('badge', STATE_BADGES[state])}>{STATE_LABELS[state]}</span>
                </span>
                <span role="cell" className="mgmt-cell-muted">
                  {item.lastOkAt ? formatDateTime(item.lastOkAt) : 'noch keine'}
                </span>
                <span role="cell" className="mgmt-cell-muted">
                  {item.size === null ? '–' : formatSize(item.size)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
