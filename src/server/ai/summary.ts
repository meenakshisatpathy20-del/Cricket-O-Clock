// Three highlights at the end of an innings. Code finds them; the AI makes them sound good.
import type { InningsState, MatchState } from '../../shared/types.ts';
import { publish } from '../bus.ts';
import { db, schema as t } from '../db/index.ts';
import { cycleBalls } from '../store.ts';
import { findInvention } from './check.ts';
import { askJson } from './provider.ts';
import { templateSummary } from './templates.ts';

const SYSTEM = `Rewrite this cricket innings summary so fans enjoy it. Keep every fact, name and number exactly as given and add none.
Use one headline of at most 16 words and exactly three highlights, in the same order, each at most 22 words.
Reply with JSON: {"headline":"...","highlights":["...","...","..."]}`;

export async function writeSummary(matchId: string, state: MatchState, inn: InningsState) {
  const balls = (await cycleBalls(matchId, state.cycle)).filter((b) => b.innings === state.innings);
  const base = templateSummary(inn, balls);
  let { headline } = base;
  let highlights = base.highlights;
  let source: 'ai' | 'template' = 'template';
  try {
    const r = await askJson<{ headline?: string; highlights?: string[] }>(SYSTEM, JSON.stringify({ headline: base.headline, highlights: base.highlights.map((h) => h.text) }), 9000, 700);
    const lines = r.highlights ?? [];
    if (r.headline && lines.length === 3 && !findInvention(r.headline, base.headline) && lines.every((l, i) => typeof l === 'string' && !findInvention(l, base.highlights[i].text))) {
      headline = r.headline;
      highlights = base.highlights.map((h, i) => ({ ...h, text: lines[i] }));
      source = 'ai';
    }
  } catch { /* keep the code's own wording */ }
  const [row] = await db.insert(t.inningsSummaries).values({ matchId, cycle: state.cycle, innings: state.innings, team: inn.team, headline, highlights, source }).onConflictDoNothing().returning();
  if (row) await publish('event', { type: 'innings_summary', ...row, ts: row.createdAt.getTime() });
}
