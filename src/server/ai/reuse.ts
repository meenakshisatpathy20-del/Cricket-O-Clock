// AI lines that passed our checks are kept and used again for the same kind of ball, with the new names, place and score.
// It costs no AI request, so commentary carries on when the day's free requests are gone. Every reused line is checked again.
import { desc, eq } from 'drizzle-orm';
import type { Ball } from '../../shared/types.ts';
import { db, schema as t } from '../db/index.ts';
import { toBall } from '../store.ts';
import { checkCommentary, plainHyphens } from './check.ts';
import { factsOf } from './commentary.ts';

interface Line { text: string; ball: Ball }
const PER_KIND = 60;
let bank = new Map<string, Line[]>();
/** Only a line about the same kind of ball can fit: a six for a six, caught for caught. */
const kindOf = (b: Ball) => [b.runs, b.extras, b.extraType, b.wicketType, b.freeHit, Boolean(b.zone)].join();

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

/** Rewrites a line about one ball for another. Returns null if it doesn't fit. */
export function dress({ text, ball: from }: Line, to: Ball): string | null {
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

const lately: string[] = [];
/** A line for this ball that hasn't been heard in a while, or null if we have none that fits. */
export function reuse(ball: Ball): string | null {
  const lines = (bank.get(kindOf(ball)) ?? []).filter((l) => !lately.includes(l.text));
  while (lines.length) {
    const [pick] = lines.splice(Math.floor(Math.random() * lines.length), 1), text = dress(pick, ball);
    if (text) { lately.push(pick.text); if (lately.length > 40) lately.shift(); return text; }
  }
  return null;
}
