/**
 * Local-first sync.
 *
 * 1. Every change is applied to the UI immediately and queued in an outbox (persisted, survives reloads).
 * 2. The outbox is sent to the server in order, one request at a time, retried with backoff while offline.
 * 3. The server announces new changes via server-sent events; we then pull only the delta (`/api/sync?since=`).
 *
 * The UI always renders `derive(server, pending)`: confirmed server state plus not-yet-confirmed changes.
 */
import { api, ApiError, NetworkError } from '../lib/api';
import type { CalendarEntry, CalendarSettings, DeletedResponse, Item, ItemCheck, Me, Note, Project, SyncResponse } from '../lib/types';
import { uuid } from '../lib/util';
import { clearPersisted, loadOutbox, loadSnapshot, saveOutbox, saveSnapshot } from './persist';
import { derive, emptyServer, emptyView, useStore, type Mutation, type PendingMutation, type ServerState } from './store';

// ---------- persistence ----------

let snapshotTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleSnapshot() {
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(writeSnapshot, 400);
}

function writeSnapshot() {
  clearTimeout(snapshotTimer);
  const { me, server } = useStore.getState();
  if (me) void saveSnapshot({ userId: me.id, me, server });
}

function writeOutbox() {
  const { me, pending } = useStore.getState();
  if (me) saveOutbox({ userId: me.id, pending });
}

// ---------- merging server data ----------

type Entity = { id: string; seq: number; deleted?: boolean };

/** Newer seq wins. Deletions leave a tombstone so an older copy arriving late is ignored. */
function merge<T extends Entity>(map: Record<string, T>, entity: T, tombstones: Record<string, number>) {
  if (entity.deleted) {
    const current = map[entity.id];
    if (!current || current.seq <= entity.seq) delete map[entity.id];
    tombstones[entity.id] = Math.max(tombstones[entity.id] ?? 0, entity.seq);
    return;
  }
  if ((tombstones[entity.id] ?? -1) >= entity.seq) return;
  const current = map[entity.id];
  if (!current || current.seq <= entity.seq) map[entity.id] = entity;
}

/** The settings with the higher seq (a pull that started before a change may bring the older ones). */
function newer(current: CalendarSettings | null | undefined, incoming: CalendarSettings | undefined): CalendarSettings | null {
  if (!incoming) return current ?? null;
  return current && current.seq > incoming.seq ? current : incoming;
}

function applySync(res: SyncResponse) {
  useStore.setState((s) => {
    const prev = s.server;
    const tombstones = { ...prev.tombstones };
    // Complete state: start over, but keep what was confirmed after this snapshot was taken.
    const start = <T extends Entity>(map: Record<string, T>): Record<string, T> => {
      if (!res.full) return { ...map };
      const kept: Record<string, T> = {};
      for (const id in map) if (map[id].seq > res.seq) kept[id] = map[id];
      return kept;
    };
    const projects: Record<string, Project> = start(prev.projects);
    const items: Record<string, Item> = start(prev.items);
    const entries: Record<string, CalendarEntry> = start(prev.entries);
    const checks: Record<string, ItemCheck> = start(prev.checks);
    const notes: Record<string, Note> = start(prev.notes);
    for (const project of res.projects) merge(projects, project, tombstones);
    for (const item of res.items) merge(items, item, tombstones);
    for (const entry of res.entries ?? []) merge(entries, entry, tombstones);
    for (const check of res.checks ?? []) merge(checks, check, tombstones);
    for (const note of res.notes ?? []) merge(notes, note, tombstones);

    const server: ServerState = {
      seq: res.full ? res.seq : Math.max(prev.seq, res.seq),
      users: Object.fromEntries(res.users.map((u) => [u.id, u])),
      projects,
      items,
      entries,
      checks,
      calendarSettings: newer(prev.calendarSettings, res.calendarSettings),
      notes,
      tombstones,
    };
    return { server, view: derive(server, s.pending), hydrated: true, online: true };
  });
  scheduleSnapshot();
}

function applyAck(done: PendingMutation, result: unknown) {
  useStore.setState((s) => {
    const prev = s.server;
    const server: ServerState = {
      ...prev,
      projects: { ...prev.projects },
      items: { ...prev.items },
      entries: { ...prev.entries },
      checks: { ...prev.checks },
      notes: { ...prev.notes },
      tombstones: { ...prev.tombstones },
    };
    const m = done.m;
    switch (m.type) {
      case 'project.create':
      case 'project.update':
        merge(server.projects, result as Project, server.tombstones);
        break;
      case 'item.create':
      case 'item.update':
        merge(server.items, result as Item, server.tombstones);
        break;
      case 'project.delete': {
        const { id, seq } = result as DeletedResponse;
        merge(server.projects, { id, seq, deleted: true } as Project, server.tombstones);
        for (const itemId in server.items) if (server.items[itemId].projectId === id) delete server.items[itemId];
        break;
      }
      case 'item.delete': {
        const { id, seq } = result as DeletedResponse;
        merge(server.items, { id, seq, deleted: true } as Item, server.tombstones);
        break;
      }
      case 'entry.create':
      case 'entry.update':
        merge(server.entries, result as CalendarEntry, server.tombstones);
        break;
      case 'entry.delete': {
        const { id, seq } = result as DeletedResponse;
        merge(server.entries, { id, seq, deleted: true } as CalendarEntry, server.tombstones);
        break;
      }
      case 'check.set':
        merge(server.checks, result as ItemCheck, server.tombstones);
        break;
      case 'note.create':
      case 'note.update':
        merge(server.notes, result as Note, server.tombstones);
        break;
      case 'note.delete': {
        const { id, seq } = result as DeletedResponse;
        merge(server.notes, { id, seq, deleted: true } as Note, server.tombstones);
        break;
      }
    }
    const pending = s.pending.filter((p) => p.mid !== done.mid);
    return { server, pending, view: derive(server, pending), online: true };
  });
  writeOutbox();
  scheduleSnapshot();
}

// ---------- outbox ----------

let inFlight: string | null = null;
let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = 1000;

/** Queues a change: the UI shows it right away, the server gets it in the background. */
export function enqueue(m: Mutation): void {
  const s = useStore.getState();
  if (!s.me) return;
  const pending = [...s.pending];
  const last = pending.at(-1);
  const canMerge = last !== undefined && last.mid !== inFlight;

  // Typing in a description (or a note) produces many updates; fold them into the one still waiting.
  if (canMerge && m.type === 'item.update' && last.m.type === 'item.update' && last.m.id === m.id) {
    pending[pending.length - 1] = { ...last, m: { ...last.m, patch: { ...last.m.patch, ...m.patch } } };
  } else if (canMerge && m.type === 'item.update' && last.m.type === 'item.create' && last.m.item.id === m.id) {
    pending[pending.length - 1] = { ...last, m: { ...last.m, item: { ...last.m.item, ...m.patch } } };
  } else if (canMerge && m.type === 'entry.update' && last.m.type === 'entry.update' && last.m.id === m.id) {
    pending[pending.length - 1] = { ...last, m: { ...last.m, patch: { ...last.m.patch, ...m.patch } } };
  } else if (canMerge && m.type === 'entry.update' && last.m.type === 'entry.create' && last.m.entry.id === m.id) {
    pending[pending.length - 1] = { ...last, m: { ...last.m, entry: { ...last.m.entry, ...m.patch } } };
  } else if (canMerge && m.type === 'note.update' && last.m.type === 'note.update' && last.m.id === m.id) {
    pending[pending.length - 1] = { ...last, m: { ...last.m, patch: { ...last.m.patch, ...m.patch } } };
  } else if (canMerge && m.type === 'note.update' && last.m.type === 'note.create' && last.m.note.id === m.id) {
    pending[pending.length - 1] = { ...last, m: { ...last.m, note: { ...last.m.note, ...m.patch } } };
  } else {
    pending.push({ mid: uuid(), at: new Date().toISOString(), userId: s.me.id, attempts: 0, m });
  }

  useStore.setState({ pending, view: derive(s.server, pending) });
  writeOutbox();
  void flush();
}

function send(m: Mutation): Promise<unknown> {
  switch (m.type) {
    case 'project.create':
      return api('POST', '/api/projects', m.project);
    case 'project.update':
      return api('PATCH', `/api/projects/${m.id}`, m.patch);
    case 'project.delete':
      return api('DELETE', `/api/projects/${m.id}`);
    case 'item.create':
      return api('POST', '/api/items', m.item);
    case 'item.update':
      return api('PATCH', `/api/items/${m.id}`, m.patch);
    case 'item.delete':
      return api('DELETE', `/api/items/${m.id}`);
    case 'entry.create':
      return api('POST', '/api/entries', m.entry);
    case 'entry.update':
      return api('PATCH', `/api/entries/${m.id}`, m.patch);
    case 'entry.delete':
      return api('DELETE', `/api/entries/${m.id}`);
    case 'check.set':
      return api('PUT', '/api/checks', m.check);
    case 'note.create':
      return api('POST', '/api/notes', m.note);
    case 'note.update':
      return api('PATCH', `/api/notes/${m.id}`, m.patch);
    case 'note.delete':
      return api('DELETE', `/api/notes/${m.id}`);
  }
}

export async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  clearTimeout(retryTimer);
  try {
    for (;;) {
      const s = useStore.getState();
      const next = s.pending[0];
      if (s.auth !== 'authenticated' || !next) return;

      inFlight = next.mid;
      let result: unknown;
      try {
        result = await send(next.m);
      } catch (error) {
        inFlight = null;
        if (handleSendError(next, error)) continue;
        return;
      }
      inFlight = null;
      retryDelay = 1000;
      applyAck(next, result);
    }
  } finally {
    inFlight = null;
    flushing = false;
  }
}

/** @returns true if the mutation was dropped and the queue can continue. */
function handleSendError(failed: PendingMutation, error: unknown): boolean {
  if (error instanceof ApiError && error.status === 401) {
    useStore.setState({ auth: 'anonymous' });
    return false;
  }
  const unreachable = error instanceof NetworkError || (error instanceof ApiError && [502, 503, 504].includes(error.status));
  if (unreachable || (error instanceof ApiError && [408, 429].includes(error.status))) {
    if (unreachable) useStore.setState({ online: false });
    scheduleRetry();
    return false;
  }
  if (error instanceof ApiError && error.status >= 500 && failed.attempts < 4) {
    useStore.setState((s) => ({
      pending: s.pending.map((p) => (p.mid === failed.mid ? { ...p, attempts: p.attempts + 1 } : p)),
    }));
    writeOutbox();
    scheduleRetry();
    return false;
  }

  // Rejected for good (validation, deleted elsewhere, ...): drop it and re-sync, so the UI shows the truth again.
  useStore.setState((s) => {
    const pending = s.pending.filter((p) => p.mid !== failed.mid);
    const reason = error instanceof Error ? error.message : 'Unbekannter Fehler';
    return { pending, view: derive(s.server, pending), notice: `Änderung nicht gespeichert: ${reason}` };
  });
  writeOutbox();
  void pull();
  return true;
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void flush(), retryDelay);
  retryDelay = Math.min(retryDelay * 2, 30_000);
}

// ---------- pull ----------

let pulling: Promise<void> | null = null;
let pullAgain = false;

/** Fetches what changed since our last known seq. Concurrent calls collapse into one follow-up pull. */
export function pull(): Promise<void> {
  if (pulling) {
    pullAgain = true;
    return pulling;
  }
  const run = async () => {
    try {
      do {
        pullAgain = false;
        const { auth, server } = useStore.getState();
        if (auth !== 'authenticated') return;
        applySync(await api<SyncResponse>('GET', `/api/sync?since=${server.seq}`));
      } while (pullAgain);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) useStore.setState({ auth: 'anonymous' });
      else if (error instanceof NetworkError || (error instanceof ApiError && error.status >= 502)) {
        useStore.setState({ online: false });
      }
    }
  };
  // Reset via .finally (always async), so it can't run before the assignment when run() returns immediately.
  pulling = run().finally(() => {
    pulling = null;
  });
  return pulling;
}

// ---------- live events ----------

let events: EventSource | null = null;
let eventsRetry: ReturnType<typeof setTimeout> | undefined;

function connectEvents() {
  if (events || useStore.getState().auth !== 'authenticated') return;
  const source = new EventSource('/api/events');
  events = source;

  // (Re)connected: catch up on everything we missed and send what's waiting.
  source.addEventListener('hello', () => {
    useStore.setState({ online: true });
    void pull();
    void flush();
  });
  source.addEventListener('change', (event) => {
    const seq = Number((event as MessageEvent<string>).data);
    if (seq > useStore.getState().server.seq) void pull();
  });
  source.onerror = () => {
    // The browser retries network errors by itself; an HTTP error (401, proxy 502) closes the stream for good.
    if (source.readyState !== EventSource.CLOSED) return;
    source.close();
    if (events === source) events = null;
    clearTimeout(eventsRetry);
    eventsRetry = setTimeout(connectEvents, 5000);
    void pull(); // tells us whether the session expired (→ login) or the server is just down
  };
}

function disconnectEvents() {
  clearTimeout(eventsRetry);
  events?.close();
  events = null;
}

// ---------- session ----------

let listenersInstalled = false;

function installLifecycleListeners() {
  if (listenersInstalled) return;
  listenersInstalled = true;
  window.addEventListener('online', () => {
    void flush();
    void pull();
    connectEvents();
  });
  window.addEventListener('offline', () => useStore.setState({ online: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      connectEvents();
      void pull();
      void flush();
    } else {
      writeSnapshot();
      writeOutbox();
    }
  });
  window.addEventListener('pagehide', () => {
    writeSnapshot();
    writeOutbox();
  });
}

function startSession(me: Me) {
  const s = useStore.getState();
  if (s.me && s.me.id !== me.id) {
    // Someone else signed in on this device: the cached data isn't theirs.
    useStore.setState({ server: emptyServer(), pending: [], view: emptyView(), hydrated: false });
    void clearPersisted();
  }
  useStore.setState({ me, auth: 'authenticated', bootError: null });
  writeSnapshot();
  writeOutbox();
  // With a start password the server answers nothing else until there is an own one (see changePassword).
  if (me.mustChangePassword) return;
  connectEvents();
  void pull();
  void flush();
}

/** Sets a new own password. Other devices get signed out; this one carries on (and starts syncing if it was waiting). */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  startSession(await api<Me>('POST', '/api/me/password', { currentPassword, newPassword }));
}

export async function boot(): Promise<void> {
  installLifecycleListeners();
  useStore.setState({ bootError: null });

  const snapshot = await loadSnapshot();
  if (snapshot) {
    const outbox = loadOutbox();
    const pending = outbox?.userId === snapshot.userId ? outbox.pending : [];
    // Caches from before the calendar (or Notes) lack their maps.
    const server: ServerState = { ...emptyServer(), ...snapshot.server };
    useStore.setState({
      me: snapshot.me,
      server,
      pending,
      view: derive(server, pending),
      hydrated: true,
    });
  }

  try {
    startSession(await api<Me>('GET', '/api/auth/me'));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      useStore.setState({ auth: 'anonymous' });
    } else if (snapshot) {
      // Server unreachable: keep working on the cached data and sync as soon as it's back.
      useStore.setState({ auth: 'authenticated', online: false });
      connectEvents();
    } else {
      useStore.setState({ bootError: 'Keine Verbindung zum Server.' });
    }
  }
}

/** New calendar settings from the server (e.g. after changing the reminder time): show them and keep them offline. */
export function updateCalendarSettings(settings: CalendarSettings): void {
  useStore.setState((s) => ({ server: { ...s.server, calendarSettings: newer(s.server.calendarSettings, settings) } }));
  writeSnapshot();
}

export async function login(email: string, password: string): Promise<void> {
  startSession(await api<Me>('POST', '/api/auth/login', { email, password }));
}

export async function logout(): Promise<void> {
  try {
    await api('POST', '/api/auth/logout');
  } catch {
    // offline: log out locally anyway
  }
  disconnectEvents();
  clearTimeout(retryTimer);
  await clearPersisted();
  useStore.setState({
    auth: 'anonymous',
    me: null,
    server: emptyServer(),
    pending: [],
    view: emptyView(),
    hydrated: false,
  });
}
