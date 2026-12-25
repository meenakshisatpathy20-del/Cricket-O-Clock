// The realtime centre. Keeps recent balls in memory and sends every event to every fan of a match.
import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Ball, MatchState, ServerEvent } from '../shared/types.ts';
import { config } from './config.ts';
import { db, schema as t } from './db/index.ts';
import { publish, subscribe } from './bus.ts';
import { ballsAfter, getMatch, MATCHES } from './store.ts';

interface Room { streamId: string; state: MatchState; last: number; recent: Ball[]; fans: Set<Fan>; pulling: Promise<void> | null }
interface Fan { socket: WebSocket; last: number; alive: boolean }

const SLOW_FAN_BYTES = 4_000_000;
/** About 14 hours of balls. Further back than this, a fan starts again from the current match. */
const LONGEST_REPLAY = 20_000, PAGE = 500;
let longReplays = 0;
const rooms = new Map<string, Room>();
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const serverId = randomUUID();
const others = new Map<string, { counts: Record<string, number>; at: number }>();
let closing = false;

export async function startHub() {
  for (const { id } of MATCHES) {
    // Balls first: if another server bowls in between, the score is ahead of our balls and catchUp() fetches the missing one.
    const recent = await ballsAfter(id, 0);
    const match = (await getMatch(id))!;
    rooms.set(id, { streamId: match.streamId, state: match.state, last: recent.at(-1)?.seq ?? match.lastSeq, recent, fans: new Set(), pulling: null });
  }
  subscribe('event', (e: ServerEvent & { state?: MatchState }) => void receive(e));
  subscribe('presence', (p) => { if (p.serverId !== serverId) others.set(p.serverId, { counts: p.counts, at: Date.now() }); });
  every(1000, () => { for (const id of rooms.keys()) void catchUp(id); });
  every(4000, () => publish('presence', { serverId, counts: Object.fromEntries([...rooms].map(([id, r]) => [id, r.fans.size])) }));
  every(25_000, checkHeartbeats);
}
const every = (ms: number, fn: () => unknown) => setInterval(() => void Promise.resolve(fn()).catch((err) => console.error('Hub task failed:', err.message)), ms).unref();

export const room = (id: string) => rooms.get(id);

export function viewers(id: string): number {
  let n = rooms.get(id)?.fans.size ?? 0;
  for (const [server, o] of others) if (Date.now() - o.at > 12_000) others.delete(server); else n += o.counts[id] ?? 0;
  return n;
}

async function receive(e: ServerEvent & { state?: MatchState }) {
  const r = rooms.get(e.matchId);
  if (!r) return;
  if (e.type === 'ball') {
    const { state, ...ball } = e;
    // The next ball in order goes straight out. Anything else means we missed one: read the database.
    if (ball.seq === r.last + 1 && state && !r.pulling) deliver(r, ball as Ball, state); else if (ball.seq > r.last) await catchUp(e.matchId);
    return;
  }
  if (e.type === 'commentary_update') {
    const ball = r.recent.find((b) => b.seq === e.ballSeq);
    if (ball) { ball.commentary = e.commentary; ball.commentarySource = e.source; }
  }
  const text = JSON.stringify(e);
  for (const fan of r.fans) push(fan, text);
}

/** Safety net: if Redis lost a message, the balls are still in the database. */
async function catchUp(id: string): Promise<void> {
  const r = rooms.get(id)!;
  if (r.pulling) return r.pulling;
  r.pulling = (async () => {
    const [row] = await db.select({ lastSeq: t.matches.lastSeq }).from(t.matches).where(eq(t.matches.id, id));
    if (row.lastSeq <= r.last) return;
    const [missed, match] = await Promise.all([ballsAfter(id, r.last), getMatch(id)]);
    for (const ball of missed) if (ball.seq > r.last) deliver(r, ball, match!.state);
  })().finally(() => { r.pulling = null; });
  return r.pulling;
}

function deliver(r: Room, ball: Ball, state: MatchState) {
  r.last = ball.seq;
  r.state = state;
  r.recent.push(ball);
  if (r.recent.length > config.replayLimit) r.recent.shift();
  const text = JSON.stringify(ball);
  for (const fan of r.fans) if (ball.seq > fan.last) { fan.last = ball.seq; push(fan, text); }
}

function push(fan: Fan, text: string) {
  if (fan.socket.readyState !== WebSocket.OPEN) return;
  // A stalled phone must not fill our memory. It reconnects with its last seq and misses nothing.
  if (fan.socket.bufferedAmount > SLOW_FAN_BYTES) { fan.socket.terminate(); return; }
  fan.socket.send(text);
}

export async function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const id = url.searchParams.get('matchId') ?? 'demo', since = url.searchParams.get('since'), r = rooms.get(id);
  if (!r || closing) { socket.end(`HTTP/1.1 ${r ? '503 Service Unavailable' : '404 Not Found'}\r\nConnection: close\r\n\r\n`); return; }
  // A fan coming from the other server may have seen a ball this server hasn't heard about yet. Every ball is saved
  // before it is sent, so the database knows. Twice, because a check already running may have started too early.
  for (let i = 0; i < 2 && Number(since) > r.last; i++) await catchUp(id).catch(() => {});
  if (socket.destroyed) return;
  wss.handleUpgrade(req, socket, head, (ws) => {
    const asked = Number(since), oldest = r.recent[0]?.seq ?? 1;
    if (Number.isInteger(asked) && asked > 0 && asked < oldest - 1 && r.last - asked <= LONGEST_REPLAY) longJoin(id, r, ws, asked).catch((err) => { console.error('Long replay failed:', err.message); ws.terminate(); });
    else join(r, ws, since);
  });
}

/**
 * For a fan away so long that memory no longer holds their next ball. Pages come from the database, one at a time and only
 * as fast as the fan can take them. Once they reach the balls we hold, attach() finishes in one step like any other join.
 */
async function longJoin(id: string, r: Room, socket: WebSocket, since: number) {
  const open = () => socket.readyState === WebSocket.OPEN;
  socket.on('error', () => socket.terminate());
  while (longReplays >= 4 && open()) await new Promise((done) => setTimeout(done, 100));
  longReplays++;
  try {
    let page = await ballsAfter(id, since, PAGE);
    // Deleted after 14 days, so this fan can't have them all: tell them to start again.
    if (page[0]?.seq !== since + 1) return join(r, socket, String(since));
    socket.send(JSON.stringify(welcome(r, r.last - since)));
    for (let at = since; ;) {
      for (const ball of page.slice(0, -1)) socket.send(JSON.stringify(ball));
      const sent = new Promise<void>((done, fail) => socket.send(JSON.stringify(page.at(-1)), (err) => (err ? fail(err) : done())));
      const stuck = setTimeout(() => socket.terminate(), 30_000);
      await sent.catch(() => {}).finally(() => clearTimeout(stuck));
      if (!open()) return;
      at = page.at(-1)!.seq;
      if (at >= (r.recent[0]?.seq ?? 1) - 1) return attach(r, socket, at);
      page = await ballsAfter(id, at, PAGE);
      if (!open()) return;
      if (page[0]?.seq !== at + 1) return socket.terminate();
    }
  } finally { longReplays--; }
}
const welcome = (r: Room, replaying: number, reset = false, truncated = false) => ({ type: 'welcome', now: Date.now(), streamId: r.streamId, lastSeq: r.last, replaying, reset, truncated, state: r.state });

/**
 * The whole join runs in one go with nothing awaited, so no live ball can slip in between
 * "send what was missed" and "start sending live". That is the reconnect guarantee.
 */
function join(r: Room, socket: WebSocket, sinceText: string | null) {
  const asked = sinceText === null || sinceText === '' ? r.last : Number(sinceText);
  // A nonsense or future number would leave a fan waiting forever, so start them again from the oldest ball we hold.
  const reset = !Number.isInteger(asked) || asked < 0 || asked > r.last;
  const since = reset ? 0 : asked;
  const oldest = r.recent[0]?.seq ?? 1;
  socket.on('error', () => socket.terminate());
  socket.send(JSON.stringify(welcome(r, r.recent.filter((b) => b.seq > since).length, reset, since > 0 && oldest > since + 1)));
  attach(r, socket, since);
}
/** Sends every ball we hold after `since` and joins the live list. Nothing awaited here either. */
function attach(r: Room, socket: WebSocket, since: number) {
  const fan: Fan = { socket, last: r.last, alive: true };
  for (const ball of r.recent) if (ball.seq > since) socket.send(JSON.stringify(ball));
  r.fans.add(fan);
  socket.on('pong', () => { fan.alive = true; });
  // The browser cannot send protocol pings, so it sends a small message to test a connection after waking up.
  socket.on('message', () => { fan.alive = true; push(fan, '{"type":"pong"}'); });
  socket.on('close', () => r.fans.delete(fan));
}

function checkHeartbeats() {
  for (const r of rooms.values()) for (const fan of r.fans) {
    if (!fan.alive) { fan.socket.terminate(); r.fans.delete(fan); continue; }
    fan.alive = false;
    fan.socket.ping();
  }
}

/** On shutdown tell fans to reconnect; the other server gives them what they missed. */
export function closeHub() {
  closing = true;
  for (const r of rooms.values()) for (const fan of r.fans) fan.socket.close(1012, 'Server restarting');
}
