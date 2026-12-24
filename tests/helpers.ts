// Shared by the contract tests and the load test. Works on a local server or the live link (BASE_URL).
import { WebSocket } from 'ws';
import type { Ball } from '../src/shared/types.ts';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until<T>(what: string, fn: () => T | Promise<T>, ms = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`); await sleep(20); }
}
export async function call(base: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await fetch(base + path, {
    method: opts.body === undefined ? 'GET' : 'POST',
    headers: { ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, body: await res.json() as any };
}
let n = 0;
export async function newFan(base: string, name = 'Test Fan') {
  const email = `fan-${Date.now()}-${process.pid}-${n++}@example.com`;
  const r = await call(base, '/api/auth/signup', { body: { email, password: 'secret-pass', name } });
  if (r.status !== 201) throw new Error(`Sign up failed: ${JSON.stringify(r)}`);
  return { token: r.body.token as string, id: r.body.user.id as string, email };
}

export class Client {
  messages: any[] = [];
  balls: Ball[] = [];
  arrived: number[] = [];
  welcomedAt = 0;
  private constructor(readonly socket: WebSocket) {}
  static open(base: string, matchId: string, since?: number): Promise<Client> {
    const socket = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=${matchId}${since === undefined ? '' : `&since=${since}`}`);
    const c = new Client(socket);
    socket.on('message', (d) => { const m = JSON.parse(String(d)); c.messages.push(m); if (m.type === 'welcome') c.welcomedAt = Date.now(); if (m.type === 'ball') { c.balls.push(m); c.arrived.push(Date.now() - m.ts); } });
    return new Promise((resolve, reject) => { socket.on('open', () => resolve(c)); socket.on('error', reject); });
  }
  get last() { return this.balls.at(-1)?.seq ?? 0; }
  of(type: string) { return this.messages.filter((m) => m.type === type); }
  close() { this.socket.terminate(); }
}
/** Lists anything missing, repeated or out of order. An empty list means a perfect feed. */
export function problems(seqs: number[]): string[] {
  return seqs.slice(1).flatMap((s, i) => (s === seqs[i] + 1 ? [] : [s <= seqs[i] ? `repeat/out of order ${seqs[i]}->${s}` : `gap ${seqs[i]}->${s}`]));
}
