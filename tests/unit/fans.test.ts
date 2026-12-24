import { describe, expect, it } from 'vitest';
import { badgesFor, levelFor, LEVELS, type FanStats } from '../../src/engine/badges.ts';
import { mostVoted, performers, shortlist } from '../../src/engine/impact.ts';
import { applyBall, newMatch } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
import { parseShirt } from '../../src/shared/shirt.ts';

const none: FanStats = { points: 0, played: 0, exact: 0, bestStreak: 0, bigOvers: 0, chase: 0, playerVotes: 0 };
const won = (s: Partial<FanStats>) => badgesFor({ ...none, ...s }).filter((b) => b.have >= b.need).map((b) => b.id);

describe('badges and levels', () => {
  it('gives nothing to a new fan and each badge exactly at its target', () => {
    expect(won({})).toEqual([]);
    expect(won({ bestStreak: 2 })).toEqual([]);
    expect(won({ bestStreak: 3 })).toEqual(['hat-trick']);
    expect(won({ points: 99 })).toEqual([]);
    expect(won({ points: 100 })).toEqual(['century']);
    expect(badgesFor({ ...none, points: 5000 }).find((b) => b.id === 'century')!.have).toBe(100);
  });
  it('changes level exactly on each threshold', () => {
    LEVELS.forEach(([from, name], i) => { expect(levelFor(from).name).toBe(name); if (i) expect(levelFor(from - 1).number).toBe(i); });
    expect(levelFor(99999).next).toBeNull();
  });
});
describe('player of the match', () => {
  let n = 5; const rng = () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
  let s = newMatch(0, 0, 10);
  while (!s.result) s = applyBall(s, nextBall(s, rng));
  it('scores every run off the bat and every wicket once', () => {
    const runs = s.inns.flatMap((i) => i.batters).reduce((a, b) => a + b.runs, 0), wickets = s.inns.flatMap((i) => i.bowlers).reduce((a, b) => a + b.wickets, 0);
    expect(performers(s).reduce((a, p) => a + p.impact, 0)).toBe(runs + 20 * wickets);
  });
  it('lists five players, and keeps anyone with votes', () => {
    const all = performers(s), outsider = all.at(-1)!.name;
    expect(shortlist(s, {})).toHaveLength(5);
    expect(shortlist(s, { [outsider]: 1 }).map((p) => p.name)).toContain(outsider);
  });
  it('names everyone who is level on votes', () => {
    expect(mostVoted({})).toBeNull();
    expect(mostVoted({ A: 2, C: 3, B: 3 })).toEqual({ names: ['B', 'C'], votes: 3 });
  });
});
it('accepts only real shirts', () => {
  expect(parseShirt('IND-18')).toEqual({ team: 'IND', number: 18 });
  for (const bad of ['', null, 'XXX-1', 'IND-100', 'IND--1', 'ind-1', 'IND-1 ']) expect(parseShirt(bad)).toBeNull();
});
