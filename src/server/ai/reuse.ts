// AI lines that passed our checks are kept and used again for the same kind of ball, with the new names, place and score.
// It costs no AI request, so commentary carries on when the day's free requests are gone. Every reused line is checked again.
import { readFileSync } from 'node:fs';
import { desc, eq } from 'drizzle-orm';
import type { Ball } from '../../shared/types.ts';
import { db, schema as t } from '../db/index.ts';
import { toBall } from '../store.ts';
import { checkCommentary, plainHyphens } from './check.ts';
import { factsOf } from './commentary.ts';

/** A line about a real ball, or, with no ball, one from the library with gaps to fill. */
interface Line { text: string; ball: Ball | null }
const PER_KIND = 60;
let bank = new Map<string, Line[]>();
/** Only a line about the same kind of ball can fit: a six for a six, caught for caught. */
export const kindOf = (b: Ball) => [b.runs, b.extras, b.extraType, b.wicketType, Boolean(b.zone)].join();
/** Written with AI before launch, for every kind of ball, so a new server never runs out. The gaps are filled for each ball. */
export const library: Record<string, string[]> = JSON.parse(readFileSync(new URL('./library.json', import.meta.url), 'utf8'));
const starters = (b: Ball): Line[] => (library[kindOf(b)] ?? []).map((text) => ({ text, ball: null }));

export function remember(ball: Ball, line: string, to = bank) {
  const text = plainHyphens(line);
  const lines = to.get(kindOf(ball)) ?? [];
  if (lines.some((l) => l.text === text)) return;
  lines.push({ ball, text });
  to.set(kindOf(ball), lines.slice(-PER_KIND));
}
/** Reads past AI lines from the database, so a restart, or the other server's lines, are included. */
export async function loadLines() {
  const rows = await db.select().from(t.balls).where(eq(t.balls.commentarySource, 'ai')).orderBy(desc(t.balls.createdAt)).limit(3000), fresh = new Map<string, Line[]>();
  for (const b of rows.reverse().map(toBall)) remember(b, b.commentary!, fresh);
  bank = fresh;
}

/** Fills the gaps in a library line, then checks it like a new line. */
export function fill(line: string, b: Ball): { text: string; problem: string | null } {
  const gaps: Record<string, string> = { batter: b.batter, bowler: b.bowler, place: b.zone ?? '?', score: `${b.score.runs}/${b.score.wickets}` };
  const text = line.replace(/\{(\w+)\}/g, (_, gap) => gaps[gap] ?? '?'), said = text.charAt(0).toUpperCase() + text.slice(1);
  return { text: said, problem: said.includes('?') ? 'has a gap that does not fit' : checkCommentary(said, b, factsOf(b), false) };
}
/** Rewrites a line about one ball for another. Returns null if it doesn't fit. */
export function dress({ text, ball: from }: Line, to: Ball): string | null {
  if (!from) { const r = fill(text, to); return r.problem ? null : r.text; }
  const swap = new Map<string, string>();
  const add = (a: string, b: string) => { const k = a.toLowerCase(); if (swap.has(k) && swap.get(k) !== b) return false; swap.set(k, b); return true; };
  for (const who of ['batter', 'bowler'] as const) {
    const a = from[who].split(' '), b = to[who].split(' ');
    if (!add(from[who], to[who]) || !add(a[0], b[0]) || !add(a.at(-1)!, b.at(-1)!)) return null;
  }
  if (from.zone && to.zone) add(from.zone, to.zone);
  add(`${from.score.runs}/${from.score.wickets}`, `${to.score.runs}/${to.score.wickets}`);
  // All at once and longest first, so a name that was just put in is never replaced again.
  const words = [...swap.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace('/', '\\/'));
  const line = text.replace(new RegExp(`(?<![\\p{L}\\d])(?:${words.join('|')})(?![\\p{L}\\d])`, 'giu'), (m) => swap.get(m.toLowerCase())!);
  return checkCommentary(line, to, factsOf(to)) ? null : line;
}

/** When each line was last used, so the ones fans heard longest ago come round first. */
const heard = new Map<string, number>();
let turn = 0;
/** A line that fits this ball, preferring lines not heard yet. Null if none fits, and the built-in line stays. */
export function reuse(ball: Ball): string | null {
  const lines = [...(bank.get(kindOf(ball)) ?? []), ...starters(ball)].map((l) => ({ l, order: heard.get(l.text) ?? -Math.random() })).sort((a, b) => a.order - b.order);
  for (const { l } of lines) {
    const text = dress(l, ball);
    if (text) { heard.set(l.text, ++turn); return text; }
  }
  return null;
}
