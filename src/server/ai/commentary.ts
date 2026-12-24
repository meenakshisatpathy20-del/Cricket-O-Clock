// Writes an AI line for every ball, after the ball has already gone out to fans.
import type { Ball } from '../../shared/types.ts';
import { config } from '../config.ts';
import { publish } from '../bus.ts';
import { saveCommentary } from '../store.ts';
import { checkCommentary } from './check.ts';
import { count } from './counters.ts';
import { aiStatus, askJson } from './provider.ts';

const SYSTEM = `You are a warm, witty cricket commentator writing for fans who love the game.
For each delivery write ONE line of at most 20 words, based ONLY on its data.
Never add a number, name, place, shot type, ball type, speed or crowd detail that is not in the data.
Say clearly when it is a wicket, a six, a four, a wide or a no-ball. Vary your openings. No emojis or hashtags.
Reply with JSON: {"lines":[{"seq":123,"text":"..."}]}`;

// Without the seq: it is our own bookkeeping, and a made-up "50" must not pass because this was ball 50.
const factsOf = (b: Ball) => ({
  over: b.over, ball: b.ballInOver, batter: b.batter, bowler: b.bowler, runsOffBat: b.runs, extras: b.extras, extraType: b.extraType,
  wicket: b.wicketType, place: b.zone, freeHit: b.freeHit, scoreAfter: `${b.score.runs}/${b.score.wickets}`, overs: b.score.overs,
});
const describe = (b: Ball) => JSON.stringify({ seq: b.seq, ...factsOf(b) });

const waiting: Ball[] = [];
let busy = false, lastAt = 0, timer: NodeJS.Timeout | undefined;
let watched = () => true;
export const setWatched = (fn: () => boolean) => { watched = fn; };

export function queueCommentary(ball: Ball) {
  if (aiStatus() !== 'on') { if (aiStatus() === 'paused') count('commentary_failed'); return; }
  waiting.push(ball);
  // If the AI falls far behind, old balls keep their built-in line.
  if (waiting.length > 12) { waiting.shift(); count('commentary_failed'); }
  void work();
}

async function work(): Promise<void> {
  // With nobody watching, one request covers a whole over. It costs far less and every ball still gets a line.
  if (busy || waiting.length === 0 || (!watched() && waiting.length < 6)) return;
  const wait = lastAt + config.ai.minGapMs - Date.now();
  if (wait > 0) { clearTimeout(timer); timer = setTimeout(() => void work(), wait); return; }
  busy = true;
  lastAt = Date.now();
  const batch = waiting.splice(0, 6);
  try {
    const reply = await askJson<{ lines?: { seq: number; text: string }[] }>(SYSTEM, batch.map(describe).join('\n'), 8000, 90 * batch.length + 400);
    for (const ball of batch) {
      const text = reply.lines?.find((l) => Number(l.seq) === ball.seq)?.text?.trim();
      const problem = typeof text === 'string' ? checkCommentary(text, ball, JSON.stringify(factsOf(ball))) : 'missing';
      if (problem) { count('commentary_rejected'); continue; }
      await saveCommentary(ball.matchId, ball.seq, text!, 'ai');
      await publish('event', { type: 'commentary_update', matchId: ball.matchId, ballSeq: ball.seq, commentary: text, source: 'ai' });
      count('commentary_ai');
    }
  } catch { count('commentary_failed', batch.length); } finally {
    busy = false;
    if (waiting.length) void work();
  }
}
