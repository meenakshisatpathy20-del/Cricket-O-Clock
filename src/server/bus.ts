// Carries events between servers. With Redis, every server hears every event, whichever server caused it.
// Even one server needs this: during a deploy the old and the new one run side by side.
import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import { config } from './config.ts';

const local = new EventEmitter().setMaxListeners(50);
export const redis = config.redisUrl ? new Redis(config.redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true }) : null;
const subscriber = config.redisUrl ? new Redis(config.redisUrl, { lazyConnect: true }) : null;
let warned = 0;
const warn = (err: Error) => { if (Date.now() - warned > 30_000) { warned = Date.now(); console.error('Redis problem, using the fallback:', err.message); } };

export const redisReady = () => redis?.status === 'ready' && subscriber?.status === 'ready';

export async function startBus() {
  if (!redis || !subscriber) return;
  redis.on('error', warn);
  subscriber.on('error', warn);
  subscriber.on('message', (channel, text) => local.emit(channel.slice(4), JSON.parse(text)));
  await Promise.allSettled([redis.connect(), subscriber.connect().then(() => subscriber.subscribe('coc:event', 'coc:presence'))]);
}

export async function publish(topic: 'event' | 'presence', payload: unknown) {
  if (redis && redisReady()) {
    try { await redis.publish(`coc:${topic}`, JSON.stringify(payload)); return; } catch (err) { warn(err as Error); }
  }
  // No Redis: tell this server directly. Other servers catch up from the database within a second.
  local.emit(topic, payload);
}
export const subscribe = (topic: 'event' | 'presence', fn: (payload: any) => void) => { local.on(topic, fn); };
export async function stopBus() { await Promise.allSettled([redis?.quit(), subscriber?.quit()]); }
