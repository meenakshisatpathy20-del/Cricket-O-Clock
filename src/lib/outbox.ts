// Things a fan did without a connection. They are kept on the phone and sent when it returns.
// The server still decides everything: a prediction that arrives after its over began is refused, and the fan is told.
import { useSyncExternalStore } from 'react';
import type { Bucket } from '../shared/types.ts';
import { api, ApiError } from './api.ts';

interface Base { id: string; matchId: string; userId: string; at: number }
export type Item = Base & ({ kind: 'chat'; text: string; expired?: boolean } | { kind: 'predict'; cycle: number; innings: 1 | 2; over: number; bucket: Bucket });

const KEY = 'coc:outbox', MAX = 20, CHAT_LIFE_MS = 15 * 60_000;
const NONE: Item[] = [];
let items: Item[] | null = null, sending = false;
const listeners = new Set<() => void>();
function read(): Item[] {
  if (!items) { try { items = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Item[]; } catch { items = []; } }
  return items;
}
function write(next: Item[]) {
  items = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked: kept until the tab closes */ }
  listeners.forEach((fn) => fn());
}
export const useOutbox = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, read, () => NONE);
/** Logging out leaves nothing private behind on a shared phone. */
export const clearFor = (userId: string) => write(read().filter((i) => i.userId !== userId));
/** A shout about a ball from 15 minutes ago makes no sense now, so it isn't sent unless the fan says so. */
export const isExpired = (i: Item) => i.kind === 'chat' && (Boolean(i.expired) || Math.abs(Date.now() - i.at) > CHAT_LIFE_MS);
export const sendAgain = (id: string) => write(read().map((i) => (i.id === id && i.kind === 'chat' ? { ...i, at: Date.now(), expired: false } : i)));
export const discard = (id: string) => write(read().filter((i) => i.id !== id));

/** Returns false if there is no room, so the fan can be told and nothing is dropped quietly. */
export function keep(item: Item): boolean {
  if (read().length >= MAX) return false;
  write([...read(), item]);
  return true;
}

export const post = (i: Item) => (i.kind === 'chat'
  // The id makes a retry safe: if the first try did arrive, the server returns that message instead of saving another.
  ? api(`/api/matches/${i.matchId}/chat`, { id: i.id, text: i.text })
  : api(`/api/matches/${i.matchId}/predictions`, { cycle: i.cycle, innings: i.innings, over: i.over, bucket: i.bucket }));

export interface Flushed { said: string; accepted: number; refused: number }
/** Sends what is waiting, oldest first. Returns what to tell the fan, and what the server decided. */
export async function flush(userId: string): Promise<Flushed> {
  if (sending) return { said: '', accepted: 0, refused: 0 };
  sending = true;
  const said: string[] = [];
  let messages = 0, accepted = 0, refused = 0;
  try {
    for (const i of read().filter((x) => x.userId === userId)) {
      if (isExpired(i)) {
        if (Math.abs(Date.now() - i.at) > 86_400_000) discard(i.id);
        else if (i.kind === 'chat' && !i.expired) { write(read().map((x) => (x.id === i.id ? { ...i, expired: true } : x))); said.push(`“${i.text.slice(0, 30)}” expired and was not sent. You can still send it from Chat.`); }
        continue;
      }
      try {
        await post(i);
        discard(i.id); accepted++;
        if (i.kind === 'chat') messages++; else said.push(`Your prediction for over ${i.over} arrived in time.`);
      } catch (err) {
        const { status, code } = err as ApiError;
        // No connection, a busy server, too fast, or logged out: keep it and try again later.
        if (!status || status >= 500 || status === 429 || status === 401) break;
        discard(i.id);
        if (code === 'duplicate') accepted++; else refused++;
        // "duplicate" means an earlier try did get through.
        if (i.kind === 'chat') said.push(`“${i.text.slice(0, 30)}” wasn’t sent: ${status === 422 ? 'our moderation blocked it' : (err as Error).message}.`);
        else said.push(code === 'duplicate' ? `Your prediction for over ${i.over} was already in.` : `Over ${i.over} began before you were back, so that prediction doesn’t count.`);
      }
    }
  } finally { sending = false; }
  if (messages) said.unshift(`Sent ${messages === 1 ? 'the message' : `${messages} messages`} you wrote offline.`);
  return { said: said.join(' '), accepted, refused };
}
