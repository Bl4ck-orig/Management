/**
 * Taskboard, Kalender, Management and Notes are four web apps on one server, each under its own address:
 * board.code-black.net, calender.code-black.net, management.code-black.net and notes.code-black.net. One login for
 * all of them – the login cookie belongs to code-black.net. Each app tells the core which one it is (startApp in its
 * main.tsx). During development every app runs on its own Vite port: Taskboard 5173, Kalender 5174, Management 5175,
 * Notes 5176.
 */
export type AppKind = 'taskboard' | 'kalender' | 'management' | 'notes';

const PREFIXES: Record<AppKind, string[]> = {
  taskboard: ['board.'],
  kalender: ['calender.', 'calendar.', 'kalender.'],
  management: ['management.'],
  notes: ['notes.'],
};
const SUBDOMAIN: Record<AppKind, string> = { taskboard: 'board', kalender: 'calender', management: 'management', notes: 'notes' };
const DEV_PORT: Record<AppKind, number> = { taskboard: 5173, kalender: 5174, management: 5175, notes: 5176 };
const NAMES: Record<AppKind, string> = { taskboard: 'Taskboard', kalender: 'Kalender', management: 'Management', notes: 'Notes' };

let current: AppKind = 'taskboard';

/** Which app this bundle is – set once at startup. */
export function configureApp(kind: AppKind): void {
  current = kind;
}

export const appKind = (): AppKind => current;

const host = typeof window === 'undefined' ? '' : window.location.hostname;
const hostKind = (Object.keys(PREFIXES) as AppKind[]).find((kind) => PREFIXES[kind].some((p) => host.startsWith(p))) ?? null;
/** "code-black.net" in production ("localhost" for board.localhost …), null on an address without app prefix. */
const baseDomain = hostKind ? host.slice(host.indexOf('.') + 1) : null;

/**
 * Where an app is: its own address next to this one (same scheme and port), its Vite port during development,
 * or "<app>.localhost" when a build runs locally without a prefix.
 */
export function appUrl(kind: AppKind): string {
  if (typeof window === 'undefined') return '/';
  const { protocol, port, hostname } = window.location;
  const at = (name: string, p: string) => `${protocol}//${name}${p ? `:${p}` : ''}/`;
  if (baseDomain) return at(`${SUBDOMAIN[kind]}.${baseDomain}`, port);
  if (import.meta.env.DEV) return at(hostname, String(DEV_PORT[kind]));
  return at(`${SUBDOMAIN[kind]}.${hostname}`, port);
}

/** A page of the Taskboard (e.g. an item), from any app: a path there, a full address from the others. */
export const taskboardHref = (path: string) => (current === 'taskboard' ? path : new URL(path, appUrl('taskboard')).toString());

const underPath = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/**
 * Old links from the time when Kalender and Management were pages of the Taskboard (board.code-black.net/kalender)
 * lead to their own addresses. Only the Taskboard calls this.
 * @returns true if the browser is on its way.
 */
export function redirectOldLinks(): boolean {
  const path = window.location.pathname;
  const target = underPath(path, '/kalender') ? 'kalender' : underPath(path, '/management') ? 'management' : null;
  if (!target) return false;
  window.location.replace(`${appUrl(target)}${window.location.search}`);
  return true;
}

/** "Taskboard", "Kalender", "Management" or "Notes" – for titles and the logo line. */
export const productName = () => NAMES[current];
