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
Never add a number, name or place that is not in the data. Never say what kind of ball or shot it was (no "short ball", "edge", "cut", "drive"), because we don't know.
Don't copy the words "Result" or "Score now".
The batter hits the ball and scores the runs; the bowler never does. We don't know which fielder took a catch or a stumping, so never say who did.
Say clearly what happened, using the exact result given. Write a full, lively sentence with the batter's name. Vary your openings. No emojis or hashtags.
Reply with JSON: an object with "lines", a list with one object per delivery holding "seq" (its number) and "text" (your sentence).`;

/** The ball in plain words. Only numbers the line may use are here: over numbers and our own seq are left out, so they can't be misused. */
export function factsOf(b: Ball): string {
  const extra = b.extraType === 'wide' ? 'WIDE' : b.extraType === 'noball' ? `NO-BALL${b.runs ? `, and ${b.runs} off the bat` : ''}` : b.extraType === 'legbye' ? `${b.extras} leg bye${b.extras > 1 ? 's' : ''}, not off the bat` : b.extraType ? `${b.extras} bye${b.extras > 1 ? 's' : ''}, not off the bat` : '';
  const hit = b.runs === 6 ? 'SIX' : b.runs === 4 ? 'FOUR, a boundary' : b.runs ? `${b.runs} run${b.runs > 1 ? 's' : ''}` : 'no run';
  const result = b.isWicket ? `WICKET, ${b.batter} is out ${b.wicketType}` : extra || hit;
  return `Bowler ${b.bowler} to batter ${b.batter}. Result: ${result}${b.zone ? `, towards ${b.zone}` : ''}.${b.freeHit ? ' It was a free hit.' : ''} Score now ${b.score.runs}/${b.score.wickets}.`;
}
/** Asks for a line for each ball and checks every one. Lines with a problem are never used. */
export async function writeLines(batch: Ball[]): Promise<{ ball: Ball; text: string; problem: string | null }[]> {
  const reply = await askJson<{ lines?: { seq: number; text: string }[] }>(SYSTEM, batch.map((b) => `seq ${b.seq}: ${factsOf(b)}`).join('\n'), 8000, 90 * batch.length + 400, true);
  return batch.map((ball) => {
    const text = reply.lines?.find((l) => Number(l.seq) === ball.seq)?.text;
    return typeof text === 'string' ? { ball, text: text.trim(), problem: checkCommentary(text.trim(), ball, factsOf(ball)) } : { ball, text: '', problem: 'missing' };
  });
}

const waiting: Ball[] = [];
let busy = false, lastAt = 0, timer: NodeJS.Timeout | undefined;
let watched = () => true;
export const setWatched = (fn: () => boolean) => { watched = fn; };

export function queueCommentary(ball: Ball) {
  // With nobody watching, the built-in line is enough. It would cost more than the hosting to have AI talk to an empty ground.
  if (!watched()) return;
  if (aiStatus() !== 'on') { if (aiStatus() === 'paused') count('commentary_failed'); return; }
  waiting.push(ball);
  // If the AI falls far behind, old balls keep their built-in line.
  if (waiting.length > 12) { waiting.shift(); count('commentary_failed'); }
  void work();
}

async function work(): Promise<void> {
  if (busy || waiting.length === 0) return;
  const wait = lastAt + config.ai.minGapMs - Date.now();
  if (wait > 0) { clearTimeout(timer); timer = setTimeout(() => void work(), wait); return; }
  busy = true;
  lastAt = Date.now();
  const batch = waiting.splice(0, 6);
  try {
    for (const { ball, text, problem } of await writeLines(batch)) {
      if (problem) { count('commentary_rejected'); continue; }
      await saveCommentary(ball.matchId, ball.seq, text, 'ai');
      await publish('event', { type: 'commentary_update', matchId: ball.matchId, ballSeq: ball.seq, commentary: text, source: 'ai' });
      count('commentary_ai');
    }
  } catch { count('commentary_failed', batch.length); } finally {
    busy = false;
    if (waiting.length) void work();
  }
}
