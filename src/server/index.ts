// Starts everything on one port: the API, the WebSocket and the web pages.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import Fastify from 'fastify';
import { addApi } from './api.ts';
import { startAuth } from './auth.ts';
import { startBots } from './bots.ts';
import { startBus, stopBus } from './bus.ts';
import { config } from './config.ts';
import { pool, setUpDatabase } from './db/index.ts';
import { closeHub, handleUpgrade, startHub, viewers } from './hub.ts';
import { startAlwaysLive } from './play.ts';
import { startPush } from './push.ts';
import { addTestLogins } from './testlogins.ts';
import { ensureMatches } from './store.ts';
import { saveCounters } from './ai/counters.ts';
import { setWatched, startCommentary } from './ai/commentary.ts';

const app = Fastify({ bodyLimit: 16_384 });
// Long JSON replies are sent squeezed. The web pages are already compressed by Next.js.
const squeeze = promisify(gzip);
app.addHook('onSend', async (req, reply, body) => {
  reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin').header('x-frame-options', 'DENY');
  if (typeof body !== 'string' || body.length < 1400 || !/\bgzip\b/.test(String(req.headers['accept-encoding']))) return body;
  reply.header('content-encoding', 'gzip').header('vary', 'accept-encoding').removeHeader('content-length');
  return squeeze(body);
});
addApi(app);
app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'No such address' }));

await setUpDatabase();
await ensureMatches();
await Promise.all([startAuth(), startPush(), startBus()]);
await startHub();
await addTestLogins();
await startBots();
await startCommentary();
setWatched(() => viewers('demo') + viewers('practice') > 0);

let webUpgrade: ((req: any, socket: any, head: any) => unknown) | null = null;
if (!config.webOff) {
  const { default: next } = await import('next');
  const web = (next as any)({ dev: !config.production, port: config.port });
  await web.prepare();
  const handle = web.getRequestHandler();
  webUpgrade = web.getUpgradeHandler();
  app.setNotFoundHandler((req, reply) => { reply.hijack(); void handle(req.raw, reply.raw); });
}
app.server.on('upgrade', (req, socket, head) => {
  // Node stops the whole program if nobody listens for a socket's errors, and a phone can vanish at any moment.
  socket.on('error', () => socket.destroy());
  if (/^\/ws(\?|$)/.test(req.url ?? '')) void handleUpgrade(req, socket, head);
  else if (webUpgrade && !config.production) webUpgrade(req, socket, head);
  else socket.destroy();
});

await app.listen({ port: config.port, host: '0.0.0.0' });
const stopMatch = startAlwaysLive();
console.log(`Cricket O'Clock is live on http://localhost:${config.port}`);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  // Stop bowling first; another server takes over at once. Then ask fans to reconnect.
  stopMatch();
  closeHub();
  setTimeout(() => process.exit(0), 8000).unref();
  await app.close();
  await saveCounters();
  await stopBus();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('unhandledRejection', (err) => console.error('Unexpected problem:', err));
