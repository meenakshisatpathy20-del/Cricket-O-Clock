import { expect, it } from 'vitest';
import { ALL_SEATS, landing, parseSeat, seatId, seatPlace, standAt, STANDS } from '../../src/shared/seats.ts';
import { cameraAt, look } from '../../src/lib/seatview.ts';

it('has 336 different seats, and every name leads back to its seat', () => {
  expect(new Set(ALL_SEATS.map(seatId)).size).toBe(336);
  for (const s of ALL_SEATS) expect(parseSeat(seatId(s))).toEqual(s);
  for (const bad of ['', 'M1-1', 'A5-1', 'A1-8', 'A0-1', 'a1-1', 'A1-1 ']) expect(parseSeat(bad)).toBeNull();
});
it('puts every seat outside the rope and in its own stand', () => {
  for (const s of ALL_SEATS) { const [x, y] = seatPlace(s); expect(Math.hypot(x, y)).toBeGreaterThan(1.1); expect(standAt(x, y)).toBe(STANDS[s.stand]); }
});
it('lands fours on the rope, sixes beyond it and other shots inside, in every direction', () => {
  for (let angle = 0; angle < 360; angle++) {
    const r = (distance: number) => Math.hypot(...landing({ angle, distance })!);
    expect(r(1)).toBeCloseTo(1, 9); expect(r(1.12)).toBeGreaterThan(1.05); expect(r(0.94)).toBeLessThan(1);
  }
  const [x, y] = landing({ angle: 90, distance: 0.5 })!;
  expect(x).toBeGreaterThan(0); expect(y).toBeCloseTo(0.25, 9);
});
it('can see the whole ground from every seat, the right way round', () => {
  for (const s of ALL_SEATS) {
    const c = cameraAt(seatId(s));
    for (let q = 0; q < 6.28; q += 0.1) expect(look(c, [Math.cos(q) * 75, Math.sin(q) * 65, 0]).depth).toBeGreaterThan(1);
    expect(look(c, [0, 0, 2]).x).toBeCloseTo(0, 6); expect(look(c, [0, 0, 9]).y).toBeGreaterThan(look(c, [0, 0, 0]).y);
  }
  // From the batter's end, the off side (right on the map) is on the right. From the bowler's end it is on the left.
  expect(look(cameraAt('C1-7'), [40, 0, 0]).x).toBeGreaterThan(0);
  expect(look(cameraAt('I1-7'), [40, 0, 0]).x).toBeLessThan(0);
});
