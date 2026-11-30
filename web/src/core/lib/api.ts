/** The server answered with an error status. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** The server could not be reached at all (offline, timeout, DNS, ...). */
export class NetworkError extends Error {
  constructor(message = 'Keine Verbindung zum Server.') {
    super(message);
    this.name = 'NetworkError';
  }
}

const TIMEOUT_MS = 15_000;
// Requests flagged keepalive survive closing the tab, but browsers cap their body size at 64 KB in total.
const KEEPALIVE_MAX_BODY = 32_000;

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<T> {
  const json = body === undefined ? undefined : JSON.stringify(body);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive: method !== 'GET' && (json?.length ?? 0) < KEEPALIVE_MAX_BODY,
      // The server rejects writes without this header (cross-site request protection).
      headers: json === undefined ? { 'X-Taskboard': '1' } : { 'X-Taskboard': '1', 'Content-Type': 'application/json' },
      body: json,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    let message = response.statusText || `HTTP ${response.status}`;
    try {
      const data: unknown = await response.json();
      if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') message = data.error;
    } catch {
      // no JSON body
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
