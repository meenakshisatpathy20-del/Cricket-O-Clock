// Writes an AI line for every ball, after the ball has already gone out to fans.
import type { Ball } from '../../shared/types.ts';
import { config } from '../config.ts';
import { publish } from '../bus.ts';
import { saveCommentary } from '../store.ts';
import { checkCommentary, plainHyphens } from './check.ts';
import { count } from './counters.ts';
import { loadLines, remember, reuse } from './reuse.ts';
import { aiStatus, askJson, LimitError } from './provider.ts';

const SYSTEM = `You are a warm, witty cricket commentator writing for fans who love the game.
For each delivery write ONE line of at most 20 words, based ONLY on its data.
Never add a number, name or place that is not in the data. Never say what kind of ball or shot it was (no "short ball", "edge", "cut", "drive"), because we don't know.
Don't copy the words "Result" or "Score now".
The batter hits the ball and scores the runs; the bowler never does. We don't know which fielder took a catch or a stumping, so never say who did.
Say clearly what happened, using the exact result given. Write a full, lively sentence with the batter's name. Vary your openings. Each delivery stands alone: never say "again" or "another". No emojis or hashtags.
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
  const reply = await askJson<{ lines?: { seq: number; text: string }[] }>(SYSTEM, batch.map((b) => `seq ${b.seq}: ${factsOf(b)}`).join('\n'), 8000, 90 * batch.length + 400, 'lines');
  return batch.map((ball) => {
    const text = reply.lines?.find((l) => Number(l.seq) === ball.seq)?.text, line = typeof text === 'string' ? plainHyphens(text.trim()) : '';
    return line ? { ball, text: line, problem: checkCommentary(line, ball, factsOf(ball)) } : { ball, text: '', problem: 'missing' };
  });
}

const waiting: Ball[] = [];
let busy = false, lastAt = 0, timer: NodeJS.Timeout | undefined;
let watched = () => true;
export const isWatched = () => watched();
export const setWatched = (fn: () => boolean) => { watched = fn; };

/** When the requests ran out, don't make fans wait for an AI line that isn't coming. */
let spentUntil = 0;
/** While requests are short, only big moments get a fresh line. The rest use the library. */
let scarceUntil = 0;
const isBig = (b: Ball) => b.isWicket || b.runs >= 4;

async function send(ball: Ball, text: string, source: 'ai' | 'reused' | 'template', blocked = false) {
  await saveCommentary(ball.matchId, ball.seq, text, source, blocked);
  if (blocked) await publish('event', { type: 'line_blocked', matchId: ball.matchId, ballSeq: ball.seq });
  await publish('event', { type: 'commentary_update', matchId: ball.matchId, ballSeq: ball.seq, commentary: text, source });
}
/** An earlier AI line if one fits this ball. If not, the built-in line it already has stays. */
async function fallBack(ball: Ball, blocked: boolean) {
  const reused = reuse(ball), text = reused ?? (blocked ? ball.commentary : null);
  if (!text) { count('commentary_failed'); return; }
  // Fans see when the fact check stopped an AI line, not only a counter on the Proof page.
  await send(ball, text, reused ? 'reused' : 'template', blocked);
  count('commentary_reused');
}
const later = (ball: Ball, blocked = false) => void fallBack(ball, blocked).catch((err) => console.error('Reused line not saved:', err.message));

export async function startCommentary() {
  await loadLines();
  setInterval(() => void loadLines().catch((err) => console.error('Past lines not loaded:', err.message)), 600_000).unref();
}

export function queueCommentary(ball: Ball) {
  // With nobody watching, a new line would cost money to talk to an empty ground. A reused one is free.
  if (!watched() || aiStatus() !== 'on' || Date.now() < spentUntil) return later(ball);
  if (Date.now() < scarceUntil && !isBig(ball)) return later(ball);
  waiting.push(ball);
  if (waiting.length > 12) later(waiting.shift()!);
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
      if (problem) { count('commentary_rejected'); later(ball, true); continue; }
      await send(ball, text, 'ai');
      remember(ball, text);
      count('commentary_ai');
    }
  } catch (err) {
    if (err instanceof LimitError) { spentUntil = Date.now() + 60_000; scarceUntil = Date.now() + 900_000; batch.push(...waiting.splice(0)); }
    batch.forEach((b) => later(b));
  } finally {
    busy = false;
    if (waiting.length) void work();
  }
}
