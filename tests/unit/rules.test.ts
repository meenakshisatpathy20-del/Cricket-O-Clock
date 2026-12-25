import { describe, expect, it } from 'vitest';
import { applyBall, bucketOf, currentInnings, newMatch, prepare, replay, runRate, scoreOf, toOvers } from '../../src/engine/rules.ts';
import { ballsToLock, nextOver } from '../../src/engine/predictions.ts';
import { nextBall, type Outcome } from '../../src/engine/simulator.ts';
import type { BallFacts, MatchState } from '../../src/shared/types.ts';

const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
const bowl = (s: MatchState, o: Outcome, patch: Partial<BallFacts> = {}) => applyBall(s, { ...nextBall(s, seeded(1), o), ...patch });
const start = () => newMatch(0, 0, 10);

describe('overs and run rate', () => {
  it('counts legal balls only', () => {
    let s = start();
    for (const o of ['1', 'wide', 'noball', '0'] as Outcome[]) s = bowl(s, o);
    expect(toOvers(currentInnings(s).legal)).toBe('0.2');
  });
  it('uses real overs for run rate: 36 runs in 4.3 overs is 8.0', () => expect(runRate(36, 27)).toBe(8));
  it('has no run rate before a ball is bowled', () => expect(runRate(0, 0)).toBe(0));
});

describe('extras', () => {
  it('an over that opens with a wide has begun: the next one is six balls away, not zero', () => {
    let s = start();
    expect(ballsToLock(s)).toBe(0);
    s = bowl(s, 'wide');
    expect([nextOver(s).over, ballsToLock(s)]).toEqual([2, 6]);
    for (let i = 0; i < 6; i++) s = bowl(s, '0');
    expect(ballsToLock(s)).toBe(0);
    s = bowl(s, 'wide');
    expect([nextOver(s).over, ballsToLock(s)]).toEqual([3, 6]);
  });
  it('a wide adds one, is not a ball faced, and is charged to the bowler', () => {
    const inn = currentInnings(bowl(start(), 'wide'));
    expect([inn.runs, inn.legal, inn.batters[0].balls, inn.bowlers[0].runs]).toEqual([1, 0, 0, 1]);
  });
  it('a no-ball hit for six adds seven, counts as faced, and gives a free hit', () => {
    const s = bowl(start(), 'noball', { runs: 6 });
    const inn = currentInnings(s);
    expect([inn.runs, inn.legal, inn.batters[0].runs, inn.batters[0].balls, inn.bowlers[0].runs, s.freeHit]).toEqual([7, 0, 6, 1, 7, true]);
  });
  it('byes count for the team but not the batter or bowler, and swap the strike', () => {
    const inn = currentInnings(bowl(start(), 'bye', { extras: 1 }));
    expect([inn.runs, inn.batters[0].runs, inn.bowlers[0].runs, inn.striker]).toEqual([1, 0, 0, 1]);
  });
  it('a free hit survives a wide and ends after a legal ball', () => {
    let s = bowl(start(), 'noball', { runs: 0 });
    s = bowl(s, 'wide'); expect(s.freeHit).toBe(true);
    s = bowl(s, '0'); expect(s.freeHit).toBe(false);
  });
});

describe('strike and wickets', () => {
  it('swaps on odd runs and again at the end of the over', () => {
    let s = start();
    for (const o of ['0', '0', '0', '0', '0', '1'] as Outcome[]) s = bowl(s, o);
    expect(currentInnings(s).striker).toBe(0);
  });
  it('does not credit the bowler with a run out', () => {
    const inn = currentInnings(bowl(start(), 'wicket', { wicketType: 'run out' }));
    expect([inn.wickets, inn.bowlers[0].wickets]).toEqual([1, 0]);
  });
  it('rejects a ball that does not follow the match', () => {
    expect(() => applyBall(start(), { ...nextBall(start(), seeded(1), '1'), batter: 'Somebody Else' })).toThrow();
  });
});

describe('innings and results', () => {
  it('ends at ten wickets, then sets a target', () => {
    let s = start();
    s = bowl(s, '4');
    for (let i = 0; i < 10; i++) s = bowl(s, 'wicket');
    expect(currentInnings(s).closed).toBe(true);
    s = bowl(s, '0');
    expect([s.innings, s.target]).toEqual([2, 5]);
  });
  it('ends the chase on the winning run', () => {
    let s = start();
    s = bowl(s, '4');
    for (let i = 0; i < 10; i++) s = bowl(s, 'wicket');
    s = bowl(s, '6');
    expect(s.result?.text).toBe('India won by 10 wickets');
  });
  it('starts a fresh match without resetting seq', () => {
    let s = start();
    for (let i = 0; i < 20; i++) s = bowl(s, 'wicket');
    expect(s.result?.text).toBe('Match tied');
    const next = bowl(s, '1');
    expect([next.cycle, next.innings, next.seq, next.startSeq]).toEqual([1, 1, 21, 20]);
  });
});

it('puts over totals in the right bucket', () => {
  expect([0, 5, 6, 10, 11, 36].map(bucketOf)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
});

describe('3,000 random matches', () => {
  it('always balance to the run, and replaying the balls gives the same scorecard', () => {
    const rng = seeded(42);
    const buckets = { '0-5': 0, '6-10': 0, '11+': 0 };
    for (let m = 0; m < 3000; m++) {
      let s = newMatch(m, 100, 10);
      const balls: BallFacts[] = [];
      while (!s.result) { const b = nextBall(s, rng); balls.push(b); s = applyBall(s, b); }
      for (const inn of s.inns) {
        const extras = Object.values(inn.extras).reduce((a, b) => a + b, 0);
        const sum = (f: (x: any) => number, xs: any[]) => xs.reduce((a, x) => a + f(x), 0);
        const ok = inn.runs === sum((b) => b.runs, inn.batters) + extras
          && inn.runs === sum((o) => o.runs, inn.overs)
          && inn.runs === sum((b) => b.runs, inn.bowlers) + inn.extras.bye + inn.extras.legbye
          && inn.legal === sum((b) => b.legal, inn.bowlers)
          && inn.wickets === inn.batters.filter((b) => b.out).length
          && inn.wickets <= 10 && inn.legal <= 60 && inn.bowlers.every((b) => b.legal <= 12)
          && scoreOf(inn).overs === toOvers(inn.legal);
        if (!ok) throw new Error(`Unbalanced scorecard in match ${m}`);
        inn.overs.forEach((o) => buckets[bucketOf(o.runs)]++);
      }
      if (m % 100 === 0) expect(replay(m, 100, 10, balls)).toEqual(s);
    }
    // No bucket should be so common that predicting is pointless.
    const total = buckets['0-5'] + buckets['6-10'] + buckets['11+'];
    console.log('Over totals:', Object.entries(buckets).map(([k, v]) => `${k} ${Math.round((v / total) * 100)}%`).join(', '));
    for (const n of Object.values(buckets)) expect(n / total).toBeGreaterThan(0.2);
    expect(prepare(newMatch(0, 0, 10)).innings).toBe(1);
  }, 30_000);
});
