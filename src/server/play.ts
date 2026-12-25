// Bowls the balls and starts everything that follows from one: scoring, votes, alerts, AI.
import type { Outcome } from '../engine/simulator.ts';
import type { Ball } from '../shared/types.ts';
import { botsReact } from './bots.ts';
import { publish } from './bus.ts';
import { config } from './config.ts';
import { queueCommentary } from './ai/commentary.ts';
import { writeSummary } from './ai/summary.ts';
import { room } from './hub.ts';
import { sendWicketAlerts } from './push.ts';
import { bowl, leaderboard, roaringStands, standBoard, tidyUp, votesFor, type Bowled } from './store.ts';

const report = (what: string) => (err: Error) => console.error(`${what} failed:`, err.message);

export async function play(matchId: string, opts: { forced?: Outcome; minGapMs?: number } = {}): Promise<Bowled | null> {
  const done = await bowl(matchId, opts);
  if (!done) return null;
  // Saved first, then sent. Fans can never see a ball that a restart could lose.
  await publish('event', { ...done.ball, state: done.state });
  // Everything below happens after the ball has gone out and must never hold up the next one.
  void after(matchId, done).catch(report('After-ball work'));
  return done;
}

async function after(matchId: string, { ball, state, settled, inningsEnded, overStarted }: Bowled) {
  queueCommentary(ball);
  if (overStarted) {
    const over = { cycle: ball.cycle, innings: ball.innings, over: ball.over };
    await publish('event', { type: 'votes', matchId, ...over, votes: await votesFor(matchId, over) });
  }
  if (settled) await publish('event', { type: 'leaderboard', matchId, leaderboard: await leaderboard(matchId), stands: await standBoard(matchId, settled.cycle), settled });
  if (settled) {
    // Two fans in one stand who both called the over exactly. Just for show: points stay 10, 3 and 0.
    const stands = await roaringStands(matchId, settled, 2);
    if (stands.length) await publish('event', { type: 'roar', matchId, over: settled.over, stands });
  }
  if (ball.isWicket) void sendWicketAlerts(ball).catch(report('Wicket alert'));
  void botsReact(ball, state, overStarted).catch(report('Bots'));
  if (inningsEnded) void writeSummary(matchId, state, inningsEnded).catch(report('Innings summary'));
}

/** Admin tool: force the next ball, or play quickly to the end of the innings. */
export async function simulate(matchId: string, outcome: Outcome | 'end-innings' | undefined, count: number): Promise<Ball[]> {
  const balls: Ball[] = [];
  for (let i = 0; i < (outcome === 'end-innings' ? 200 : count); i++) {
    const done = await play(matchId, { forced: outcome === 'end-innings' ? undefined : outcome });
    if (done) balls.push(done.ball);
    if (outcome === 'end-innings' && done?.inningsEnded) break;
  }
  return balls;
}

/**
 * Keeps the demo match alive. Every server runs this, and the database lets only one of them
 * bowl each ball, so if a server dies the other simply bowls the next one.
 */
export function startAlwaysLive() {
  let running = true, busy = false;
  const timer = setInterval(async () => {
    const r = room('demo');
    if (busy || !running || !r) return;
    if (Date.now() - (r.recent.at(-1)?.ts ?? 0) < config.ballIntervalMs) return;
    busy = true;
    try { await play('demo', { minGapMs: config.ballIntervalMs - 100 }); } catch (err) { report('Ball')(err as Error); } finally { busy = false; }
  }, 50);
  // Once at the start too: a server that is updated often would otherwise never reach the six hours.
  const clean = () => void tidyUp().catch(report('Clean-up')), cleaner = setInterval(clean, 6 * 3_600_000);
  clean();
  return () => { running = false; clearInterval(timer); clearInterval(cleaner); };
}

