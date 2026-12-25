import { expect, it } from 'vitest';
import type { Ball } from '../../src/shared/types.ts';
import { parseSeat } from '../../src/shared/seats.ts';
process.env.DATABASE_URL ??= 'postgres://unused/unused';
const { homeSeat, shout } = await import('../../src/server/bots.ts');
const { locallyAbusive } = await import('../../src/server/ai/moderation.ts');

it('gives 20 bots 20 different real seats, at most two in a stand', () => {
  const seats = Array.from({ length: 20 }, (_, i) => homeSeat(i));
  expect(new Set(seats).size).toBe(20);
  expect(seats.every(parseSeat)).toBe(true);
  for (const s of 'ABCDEFGHIJKL') expect(seats.filter((x) => x[0] === s).length).toBeLessThanOrEqual(2);
});
it('says only clean things, and only about big moments and new overs', () => {
  const ball = { batter: 'Harry Nashe', bowler: 'Kai Sunder', runs: 0, isWicket: false, score: { runs: 40, wickets: 2 } } as Ball;
  expect(shout(ball, false)).toBeNull();
  for (let i = 0; i < 200; i++) for (const b of [{ ...ball, isWicket: true }, { ...ball, runs: 6 }, { ...ball, runs: 4 }, ball]) expect(locallyAbusive(shout(b, true)!)).toBe(false);
});
