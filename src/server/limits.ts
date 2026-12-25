// "At most N actions in any window of W milliseconds", shared by all servers through Redis.
import { randomUUID } from 'node:crypto';
import { redis, redisReady } from './bus.ts';

const SCRIPT = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then
  return tonumber(redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')[2]) + ARGV[2] - ARGV[1]
end
redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 0`;
const memory = new Map<string, number[]>();

/** Returns 0 if allowed, or how many milliseconds to wait. */
export async function waitTime(key: string, limit: number, windowMs: number): Promise<number> {
  const now = Date.now();
  if (redis && redisReady()) {
    try { return Number(await redis.eval(SCRIPT, 1, `coc:limit:${key}`, now, windowMs, limit, randomUUID())); } catch { /* use memory */ }
  }
  const recent = (memory.get(key) ?? []).filter((t) => t > now - windowMs);
  if (recent.length >= limit) { memory.set(key, recent); return recent[0] + windowMs - now; }
  recent.push(now);
  memory.set(key, recent);
  return 0;
}
const spent = new Map<string, { at: number; amount: number }[]>();
/** Like waitTime, but one action can cost more than one: used for how many balls an admin bowls. Kept per server. */
export function waitToSpend(key: string, amount: number, limit: number, windowMs: number, now = Date.now()): number {
  const recent = (spent.get(key) ?? []).filter((s) => s.at > now - windowMs);
  spent.set(key, recent);
  if (recent.length && recent.reduce((n, s) => n + s.amount, amount) > limit) return recent[0].at + windowMs - now;
  recent.push({ at: now, amount });
  return 0;
}
/** Uses that may be spent by now: a quarter at once, the rest opened evenly through the day (UTC). So a small allowance can't be gone by breakfast. */
export const openedSoFar = (limit: number, now = Date.now()) => Math.floor(limit * (0.25 + 0.75 * ((now % 86_400_000) / 86_400_000)));
let today = '';
const used = new Map<string, number>();
/** Counts one use today and says whether it is still within the limit. One number, however large the limit is. */
export async function withinDailyLimit(name: string, limit: number, paced = false): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== today) { today = day; used.clear(); }
  if (paced) {
    // Look first, so being told to wait costs nothing.
    let n = used.get(name) ?? 0;
    if (redis && redisReady()) { try { n = Number(await redis.get(`coc:day:${name}:${day}`)); } catch { /* use memory */ } }
    if (n >= openedSoFar(limit)) return false;
  }
  const mine = (used.get(name) ?? 0) + 1;
  used.set(name, mine);
  if (redis && redisReady()) {
    const key = `coc:day:${name}:${day}`;
    try { const n = await redis.incr(key); if (n === 1) await redis.expire(key, 172_800); return n <= limit; } catch { /* use memory */ }
  }
  return mine <= limit;
}
// Old entries are swept away, so made-up names can't slowly fill the memory.
setInterval(() => { for (const [list, age] of [[memory, 120_000], [wrong, 300_000]] as const) for (const [k, v] of list) if (v[v.length - 1] < Date.now() - age) list.delete(k); }, 60_000).unref();
// Only wrong passwords count, so 50 fans on one office network can all log in.
const wrong = new Map<string, number[]>();
export function failedLogins(who: string, add = false): number {
  const now = Date.now(), windowMs = 5 * 60_000;
  const list = (wrong.get(who) ?? []).filter((x) => x > now - windowMs);
  if (add) list.push(now);
  if (list.length) wrong.set(who, list); else wrong.delete(who);
  return list.length >= 10 ? list[0] + windowMs - now : 0;
}
