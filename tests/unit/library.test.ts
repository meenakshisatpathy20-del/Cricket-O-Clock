import { expect, it } from 'vitest';
import type { Ball } from '../../src/shared/types.ts';
import { applyBall, currentInnings, newMatch, runRate, toOvers } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
process.env.DATABASE_URL ??= 'postgres://unused/unused';
const { fill, kindOf, library, reuse } = await import('../../src/server/ai/reuse.ts');

// 300 whole matches: every kind of ball the simulator can bowl, with up to 60 examples of each.
const matches: Ball[][] = [];
const kinds = new Map<string, Ball[]>();
for (let g = 0; g < 300; g++) for (let s = newMatch(g, 0, 10); !s.result;) {
  const f = nextBall(s, Math.random); s = applyBall(s, f);
  const i = currentInnings(s), b: Ball = { ...f, type: 'ball', matchId: 'x', seq: s.seq, cycle: g, totalRuns: f.runs + f.extras, ts: 0, commentary: null, commentarySource: null, score: { runs: i.runs, wickets: i.wickets, overs: toOvers(i.legal), runRate: runRate(i.runs, i.legal) } }, list = kinds.get(kindOf(b)) ?? [];
  if (list.length < 60) list.push(b); else if (Math.random() < 0.05) list[Math.floor(Math.random() * 60)] = b;
  kinds.set(kindOf(b), list);
  if (g < 10) (matches[g] ??= []).push(b);
}

it('has lines for every kind of ball the simulator can bowl', () => {
  expect([...kinds.keys()].filter((k) => (library[k]?.length ?? 0) < 5)).toEqual([]);
});
it('has only lines that read correctly for nearly every ball of their kind', () => {
  const bad: string[] = [];
  for (const [k, balls] of kinds) for (const line of library[k] ?? []) {
    const wrong = balls.map((b) => fill(line, b)).filter((r) => r.problem);
    if (wrong.length > balls.length * 0.1) bad.push(`${line} (${wrong[0].problem})`);
  }
  expect(bad).toEqual([]);
});
it('never repeats a line, and finds one for almost every ball of a match', () => {
  const all = Object.values(library).flat();
  expect(new Set(all).size).toBe(all.length);
  const said = matches.flat().map((b) => reuse(b));
  expect(said.filter(Boolean).length / said.length).toBeGreaterThan(0.98);
  // Ten matches in a row: nothing is heard twice within 20 balls.
  expect(said.filter((s, i) => s && said.slice(Math.max(0, i - 20), i).includes(s))).toEqual([]);
});
