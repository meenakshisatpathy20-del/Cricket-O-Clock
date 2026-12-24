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
setInterval(() => { const old = Date.now() - 120_000; for (const [k, v] of memory) if (v[v.length - 1] < old) memory.delete(k); }, 60_000).unref();
