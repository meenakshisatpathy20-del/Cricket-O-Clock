// Wicket alerts, even when the page is closed. They cover one match, then stop by themselves.
import * as webpush from 'web-push';
import { and, eq, lt } from 'drizzle-orm';
import type { Ball } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { currentInnings } from '../engine/rules.ts';
import { db, schema as t, settingOr } from './db/index.ts';
import { room } from './hub.ts';
import { site } from '../lib/site.ts';

// We send requests to the address a browser gives us, so only real push services are accepted.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
export const isPushAddress = (endpoint: string) => { try { const u = new URL(endpoint); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname); } catch { return false; } };

let keys: { publicKey: string; privateKey: string };
export async function startPush() {
  keys = JSON.parse(await settingOr('vapid', () => JSON.stringify(webpush.generateVAPIDKeys())));
}
export const pushKey = () => keys.publicKey;

export async function savePush(matchId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const cycle = room(matchId)!.state.cycle;
  await db.insert(t.pushSubscriptions).values({ matchId, cycle, ...sub }).onConflictDoUpdate({ target: t.pushSubscriptions.endpoint, set: { matchId, cycle, keys: sub.keys } });
}
export const removePush = (endpoint: string) => db.delete(t.pushSubscriptions).where(eq(t.pushSubscriptions.endpoint, endpoint));

export async function sendWicketAlerts(ball: Ball) {
  await db.delete(t.pushSubscriptions).where(and(eq(t.pushSubscriptions.matchId, ball.matchId), lt(t.pushSubscriptions.cycle, ball.cycle)));
  const subs = await db.select().from(t.pushSubscriptions).where(eq(t.pushSubscriptions.matchId, ball.matchId));
  if (!subs.length) return;
  const team = TEAMS[currentInnings(room(ball.matchId)!.state).team].name;
  const body = JSON.stringify({ title: `OUT! ${ball.batter}, ${ball.wicketType}`, body: `${team} ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs})`, url: `/match/${ball.matchId}` });
  await Promise.allSettled(subs.map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, {
    TTL: 60, timeout: 5000, vapidDetails: { subject: site.startsWith('https://') ? site : 'https://example.com', ...keys },
  }).catch((err) => { if (err.statusCode === 404 || err.statusCode === 410) return removePush(s.endpoint); throw err; })));
}
