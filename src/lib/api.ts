// Talks to our server and remembers who is logged in.
import { useSyncExternalStore } from 'react';
import { GUEST_DOMAIN } from '../shared/guest.ts';

export interface Session { token: string; user: { id: string; name: string; email: string; role: 'fan' | 'admin'; shirt?: string | null } }
export class ApiError extends Error { constructor(message: string, readonly status: number, readonly retryAfterMs = 0, readonly code?: string) { super(message); } }

const KEY = 'coc:session';
let session: Session | null | undefined;
const listeners = new Set<() => void>();

function read(): Session | null {
  if (session === undefined) { try { session = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { session = null; } }
  return session ?? null;
}
export function setSession(s: Session | null) {
  session = s;
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* private mode: stay logged in until the tab closes */ }
  listeners.forEach((fn) => fn());
}
export const useSession = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, read, () => null);

export async function api<T>(path: string, body?: unknown, headers?: (h: Headers) => void): Promise<T> {
  const token = read()?.token;
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(15_000),
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new ApiError('No connection. Check your internet and try again.', 0); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && path !== '/api/auth/login' && path !== '/api/auth/signup') { setSession(null); dispatchEvent(new Event('coc:expired')); }
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong. Please try again.', res.status, data.retryAfterMs, data.code);
  headers?.(res.headers);
  return data as T;
}
/** One tap for a judge or a fan in a hurry. It is a real account with a random password. */
export async function joinAsGuest() {
  const id = crypto.randomUUID();
  setSession(await api<Session>('/api/auth/signup', { email: `guest-${id}${GUEST_DOMAIN}`, password: crypto.randomUUID(), name: `Fan ${id.slice(0, 4).toUpperCase()}` }));
}
