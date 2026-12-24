// Three highlights at the end of an innings. Code finds them; the AI makes them sound good.
import type { InningsState, MatchState } from '../../shared/types.ts';
import { publish } from '../bus.ts';
import { db, schema as t } from '../db/index.ts';
import { cycleBalls } from '../store.ts';
import { findInvention, numbersIn } from './check.ts';
import { isWatched } from './commentary.ts';
import { askJson } from './provider.ts';
import { templateSummary } from './templates.ts';

const SYSTEM = `Rewrite this cricket innings summary so fans enjoy it. Keep every fact, name and number exactly as given and add none.
Use one headline of at most 16 words and exactly three highlights, in the same order, each at most 22 words.
Reply with JSON: "headline" (your headline) and "highlights" (a list of your three sentences).`;

/** Better wording from the AI, or null if it changed a fact, dropped a highlight or didn't answer. */
export async function reword(base: ReturnType<typeof templateSummary>): Promise<typeof base | null> {
  const r = await askJson<{ headline?: string; highlights?: string[] }>(SYSTEM, JSON.stringify({ headline: base.headline, highlights: base.highlights.map((h) => h.text) }), 9000, 700, 'lines');
  const lines = r.highlights ?? [];
  const keeps = (text: unknown, from: string) => typeof text === 'string' && text.length > 8 && text.length < 220 && !findInvention(text, from) && !loses(text, from);
  if (lines.length !== 3 || !keeps(r.headline, base.headline) || !lines.every((l, i) => keeps(l, base.highlights[i].text))) return null;
  return { headline: r.headline!, highlights: base.highlights.map((h, i) => ({ ...h, text: lines[i] })) };
}
/** True if a number in the original is missing. "24 off 29" must not become "a fine 24". */
const loses = (text: string, from: string) => { const kept = numbersIn(text); return numbersIn(from).some((n) => !kept.includes(n)); };

/** Matches run day and night, so the AI is only asked while someone is watching. */
export async function writeSummary(matchId: string, state: MatchState, inn: InningsState) {
  const balls = (await cycleBalls(matchId, state.cycle)).filter((b) => b.innings === state.innings);
  const base = templateSummary(inn, balls), better = isWatched() ? await reword(base).catch(() => null) : null;
  const [row] = await db.insert(t.inningsSummaries).values({ matchId, cycle: state.cycle, innings: state.innings, team: inn.team, ...(better ?? base), source: better ? 'ai' : 'template' }).onConflictDoNothing().returning();
  if (row) await publish('event', { type: 'innings_summary', ...row, ts: row.createdAt.getTime() });
}
