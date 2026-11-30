import { del, get, set } from 'idb-keyval';
import type { Me } from '../lib/types';
import type { PendingMutation, ServerState } from './store';

const SNAPSHOT_KEY = 'taskboard:snapshot:v1';
const OUTBOX_KEY = 'taskboard:outbox:v1';

/** Last known server state, so the app opens instantly (and offline). Lives in IndexedDB. */
export interface Snapshot {
  userId: string;
  me: Me;
  server: ServerState;
}

/** Changes not yet confirmed by the server. */
export interface Outbox {
  userId: string;
  pending: PendingMutation[];
}

export async function loadSnapshot(): Promise<Snapshot | undefined> {
  try {
    return await get<Snapshot>(SNAPSHOT_KEY);
  } catch {
    return undefined;
  }
}

export async function saveSnapshot(snapshot: Snapshot): Promise<void> {
  try {
    await set(SNAPSHOT_KEY, snapshot);
  } catch {
    // storage unavailable – the app still works, just without offline start
  }
}

// The outbox is small and goes to localStorage: synchronous writes survive even closing the tab right after a change.
export function loadOutbox(): Outbox | undefined {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as Outbox) : undefined;
  } catch {
    return undefined;
  }
}

export function saveOutbox(outbox: Outbox): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  } catch {
    // storage unavailable
  }
}

export async function clearPersisted(): Promise<void> {
  try {
    localStorage.removeItem(OUTBOX_KEY);
  } catch {
    // ignore
  }
  try {
    await del(SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}
