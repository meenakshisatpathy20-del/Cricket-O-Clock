import { expect, it } from 'vitest';
import { ALL_SEATS, nearestFree, seatId } from '../../src/shared/seats.ts';
process.env.DATABASE_URL ??= 'postgres://unused/unused';
const { openedSoFar, waitToSpend } = await import('../../src/server/limits.ts');

it('opens a small daily AI allowance bit by bit, so some is left at any hour', () => {
  const at = (h: number) => openedSoFar(197, Date.UTC(2026, 11, 26, h));
  expect([at(0), at(12), at(18)]).toEqual([49, 123, 160]);
  expect(openedSoFar(197, Date.UTC(2026, 11, 26, 23, 59, 59))).toBeLessThanOrEqual(197);
});
it('stops an admin bowling too many balls in a minute', () => {
  expect(waitToSpend('a', 130, 200, 60_000, 0)).toBe(0);
  expect(waitToSpend('a', 71, 200, 60_000, 1000)).toBe(59_000);
  expect(waitToSpend('a', 70, 200, 60_000, 1000)).toBe(0);
  expect(waitToSpend('b', 130, 200, 60_000, 1000)).toBe(0);
  expect(waitToSpend('a', 130, 200, 60_000, 60_001)).toBe(0);
});
it('offers the closest free seat in the same stand', () => {
  expect(nearestFree('C2-5', ['C2-5'])).toMatch(/^C(2-4|2-6|1-5|3-5)$/);
  expect(nearestFree('C2-5', ['C2-5', 'C2-4', 'C2-6', 'C1-5'])).toBe('C3-5');
  expect(nearestFree('C2-5', ALL_SEATS.map(seatId).filter((s) => s[0] === 'C' && s !== 'C4-1'))).toBe('C4-1');
  expect(nearestFree('C2-5', ALL_SEATS.map(seatId).filter((s) => s[0] === 'C'))).toBeNull();
});
