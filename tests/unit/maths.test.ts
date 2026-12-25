// A second scorer, written a different way on purpose. It never uses the engine's running totals:
// it takes the raw list of balls and counts with filters, as a person checking a scorebook would.
import { describe, expect, it } from 'vitest';
import { applyBall, newMatch, runRate, toOvers } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
import { ballsToLock, nextOver, openOver, pointsFor } from '../../src/engine/predictions.ts';
import { matchPulse, projected, winChance, winHistory } from '../../src/engine/insight.ts';
import { buildFacts } from '../../src/server/ai/facts.ts';
import { BUCKETS, type Ball, type BallFacts, type MatchState } from '../../src/shared/types.ts';

const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
const sum = <T>(xs: T[], f: (x: T) => number) => xs.map(f).reduce((a, b) => a + b, 0);
const total = (b: BallFacts) => b.runs + b.extras;
const legal = (b: BallFacts) => !['wide', 'noball'].includes(b.extraType ?? '');

function playMatch(m: number, rng: () => number, each?: (s: MatchState, b: BallFacts, before: MatchState) => void) {
  let s = newMatch(m, 0, 10);
  const balls: BallFacts[] = [];
  while (!s.result) { const b = nextBall(s, rng); const before = s; s = applyBall(s, b); balls.push(b); each?.(s, b, before); }
  return { s, balls };
}

describe('the engine agrees with an independent count of the balls', () => {
  it('for every figure on the scorecard, in 600 matches', () => {
    const rng = seeded(7);
    for (let m = 0; m < 600; m++) {
      const { s, balls } = playMatch(m, rng);
      s.inns.forEach((inn, i) => {
        const mine = balls.filter((b) => b.innings === i + 1);
        const wrong: string[] = [];
        const same = (what: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) wrong.push(`match ${m} innings ${i + 1} ${what}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
        same('runs', inn.runs, sum(mine, total));
        same('wickets', inn.wickets, mine.filter((b) => b.isWicket).length);
        same('legal balls', inn.legal, mine.filter(legal).length);
        for (const x of ['wide', 'noball', 'bye', 'legbye'] as const) same(x, inn.extras[x], sum(mine.filter((b) => b.extraType === x), (b) => b.extras));
        for (const c of inn.batters) {
          const his = mine.filter((b) => b.batter === c.name);
          same(c.name, [c.runs, c.balls, c.fours, c.sixes, c.out], [sum(his, (b) => b.runs), his.filter((b) => b.extraType !== 'wide').length, his.filter((b) => b.runs === 4).length, his.filter((b) => b.runs === 6).length, his.find((b) => b.isWicket)?.wicketType ?? null]);
        }
        for (const c of inn.bowlers) {
          const his = mine.filter((b) => b.bowler === c.name);
          const charge = (b: BallFacts) => (b.extraType === 'bye' || b.extraType === 'legbye' ? 0 : total(b));
          const overs = [...new Set(his.map((b) => b.over))].map((o) => his.filter((b) => b.over === o));
          same(c.name, [c.runs, c.legal, c.wickets, c.maidens], [sum(his, charge), his.filter(legal).length, his.filter((b) => b.isWicket && b.wicketType !== 'run out').length, overs.filter((o) => o.filter(legal).length === 6 && sum(o, charge) === 0).length]);
        }
        inn.overs.forEach((o, x) => same(`over ${x + 1}`, [o.runs, o.wickets], [sum(mine.filter((b) => b.over === x + 1), total), mine.filter((b) => b.over === x + 1 && b.isWicket).length]));
        const lastOut = mine.map((b) => b.isWicket).lastIndexOf(true);
        if (inn.wickets < 10) same('partnership', inn.partnership.runs, sum(mine.slice(lastOut + 1), total));
        inn.fall.forEach((f) => { const at = mine.findIndex((b) => b.isWicket && b.batter === f.batter); same(`fall ${f.wicket}`, f.runs, sum(mine.slice(0, at + 1), total)); });
        if (wrong.length) throw new Error(wrong.slice(0, 5).join('\n'));
      });
      const [a, b] = s.inns;
      expect(s.target).toBe(a.runs + 1);
      expect(s.result!.winner).toBe(b.runs > a.runs ? b.team : b.runs < a.runs ? a.team : null);
      expect(b.runs).toBeLessThanOrEqual(a.runs + 7);
    }
  }, 30_000);
  it('never lets a bowler bowl two overs in a row, and keeps each over to six legal balls', () => {
    const { balls } = playMatch(3, seeded(3));
    for (const innings of [1, 2]) for (let o = 1; o <= 10; o++) {
      const over = balls.filter((b) => b.innings === innings && b.over === o);
      if (!over.length) continue;
      expect(new Set(over.map((b) => b.bowler)).size).toBe(1);
      expect(over.filter(legal).length).toBeLessThanOrEqual(6);
      expect(balls.find((b) => b.innings === innings && b.over === o + 1)?.bowler).not.toBe(over[0].bowler);
    }
  });
});

describe('rates', () => {
  it('match values worked out by hand', () => {
    expect(runRate(10, 3)).toBe(20);        // 10 in half an over
    expect(runRate(87, 57)).toBe(9.16);     // 9.3 overs = 9.5: 87 / 9.5 = 9.1578
    expect(runRate(100, 60)).toBe(10);
    expect(toOvers(57)).toBe('9.3');
  });
  it('the required rate in Ask matches the target, runs and balls left', () => {
    playMatch(1, seeded(9), (s) => {
      if (!s.target || s.result || s.inns[s.innings - 1].legal === 60) return;
      const inn = s.inns[1], need = s.target - inn.runs, left = 60 - inn.legal;
      const chase = buildFacts(s, []).find((f) => f.id === 'chase')!.text;
      expect(chase).toContain(`need ${need} run`);
      expect(chase).toContain(`from ${left} ball`);
      expect(chase).toContain(((need * 6) / left).toFixed(2));
    });
  });
});

describe('predictions', () => {
  it('give 10 for the right bucket, 3 for the one beside it and 0 otherwise', () => {
    const table = [[4, 10, 3, 0], [5, 10, 3, 0], [6, 3, 10, 3], [10, 3, 10, 3], [11, 0, 3, 10], [30, 0, 3, 10]];
    for (const [runs, ...points] of table) expect(BUCKETS.map((b) => pointsFor(b, runs))).toEqual(points);
  });
  it('lock an over from its very first ball, even a wide, and always offer the next one', () => {
    playMatch(2, seeded(5), (s, b, before) => {
      expect(openOver(s, b.innings, b.over)).toBeNull();
      const next = nextOver(s);
      if (next.cycle === s.cycle) expect(openOver(s, next.innings, next.over)).toEqual(next);
      const lock = ballsToLock(s);
      expect(lock >= 0 && lock <= 6).toBe(true);
      expect(before.seq + 1).toBe(s.seq);
    });
  });
});

describe('estimates', () => {
  it('win chance stays between 0 and 100, is certain only at the end, and rises when fewer runs are needed', () => {
    playMatch(4, seeded(11), (s) => {
      const w = winChance(s);
      expect(w >= 0 && w <= 100).toBe(true);
      if (!s.result) expect(w > 0 && w < 100).toBe(true);
      else expect([0, 50, 100]).toContain(w);
      expect(matchPulse(s)).toBeGreaterThanOrEqual(60);
      expect(matchPulse(s)).toBeLessThanOrEqual(150);
      if (s.innings === 2 && !s.result) {
        const easier = structuredClone(s); easier.inns[1].runs += 5;
        const harder = structuredClone(s); harder.inns[1].wickets += 1;
        if (easier.inns[1].runs < s.target!) expect(winChance(easier)).toBeGreaterThanOrEqual(w);
        expect(winChance(harder)).toBeLessThanOrEqual(w);
      }
    });
  });
  it('projects the first innings to within about 11 runs at half way, without leaning high or low, on matches it was not fitted to', () => {
    const rng = seeded(4242), miss: number[] = [];
    for (let m = 0; m < 1200; m++) {
      let said: ReturnType<typeof projected> = null;
      const { s } = playMatch(m, rng, (x) => { if (x.innings === 1 && x.inns[0].legal < 6) expect(projected(x)).toBeNull(); if (x.innings === 1 && x.inns[0].legal === 30 && !said) said = projected(x); });
      if (said) miss.push((said as { runs: number }).runs - s.inns[0].runs);
    }
    expect(miss.length).toBeGreaterThan(1000);
    expect(Math.abs(sum(miss, (n) => n) / miss.length)).toBeLessThan(1.5);
    expect(sum(miss, Math.abs) / miss.length).toBeLessThan(11);
  }, 30_000);
  it('draws a win history that starts at the first ball, ends with the winner and names the biggest swing', () => {
    const { s, balls } = playMatch(5, seeded(55)), numbered = balls.map((b, i) => ({ ...b, seq: s.startSeq + 1 + i }));
    const h = winHistory(s, numbered)!, moves = h.line.slice(1).map((m, i) => Math.abs(m.chance - h.line[i].chance));
    expect(h.line.length).toBe(balls.length + 1);
    expect(h.line.at(-1)!.chance).toBe(s.result!.winner === null ? 50 : s.result!.winner === s.inns[0].team ? 100 : 0);
    expect(Math.abs(h.swing!.by)).toBe(Math.max(...moves));
    expect(winHistory(s, numbered.slice(3))).toBeNull();
  });
  it('is realistic: over 1,500 matches, sides given about a 70% chance win about that often', () => {
    const rng = seeded(987654), groups = new Map<number, [number, number, number]>();
    for (let m = 0; m < 1500; m++) {
      const seen: [number, string][] = [];
      const { s } = playMatch(m, rng, (x) => { if (x.innings === 2 && !x.result && x.inns[1].legal === 30) seen.push([winChance(x), x.inns[1].team]); });
      for (const [w, team] of seen) { const k = Math.min(4, Math.floor(w / 20)); const g = groups.get(k) ?? [0, 0, 0]; g[2] += w; g[0] += s.result!.winner === team ? 1 : 0; g[1]++; groups.set(k, g); }
    }
    const rows = [...groups].sort((a, b) => a[0] - b[0]).map(([, [won, n, said]]) => ({ said: Math.round(said / n), won: Math.round((won / n) * 100), n }));
    console.log('Win chance at half way:', rows.map((r) => `said ~${r.said}%, won ${r.won}% (${r.n})`).join(' | '));
    for (const r of rows) if (r.n > 60) expect(Math.abs(r.said - r.won)).toBeLessThan(12);
  }, 30_000);
});
