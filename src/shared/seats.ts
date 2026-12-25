// The virtual stadium: 12 stands of 4 rows and 7 seats. The map, the view from a seat and the booking API all use this.
// Positions are "ground units": (0,0) is the middle, 1 is the rope, x grows to the right and y grows towards the batter's end.
import type { BallFacts } from './types.ts';

export const STANDS = 'ABCDEFGHIJKL'.split(''), ROWS = 4, PER_ROW = 7;
/** Where the batter stands, in ground units. */
export const BATTER_Y = 0.25;
export interface Seat { seat: string; userId: string; name: string }
/** Background fans always carry this at the end of their name. */
export const isBot = (s: { name: string }) => s.name.endsWith(' (bot)');
export interface Spot { stand: number; row: number; num: number }

/** "C2-5" is stand C, row 2, seat 5. */
export function parseSeat(id: string): Spot | null {
  const m = /^([A-L])([1-4])-([1-7])$/.exec(id);
  return m && { stand: STANDS.indexOf(m[1]), row: Number(m[2]) - 1, num: Number(m[3]) - 1 };
}
export const seatId = (s: Spot) => `${STANDS[s.stand]}${s.row + 1}-${s.num + 1}`;
export const seatName = (id: string) => `Stand ${id[0]}, row ${id[1]}, seat ${id[3]}`;
export const ALL_SEATS: Spot[] = STANDS.flatMap((_, stand) => Array.from({ length: ROWS * PER_ROW }, (_, i) => ({ stand, row: Math.floor(i / PER_ROW), num: i % PER_ROW })));

/** The free seat closest to this one in the same stand, or null if the stand is full. */
export function nearestFree(id: string, taken: Iterable<string>): string | null {
  const from = parseSeat(id)!, gone = new Set(taken), away = (s: Spot) => Math.hypot(s.row - from.row, s.num - from.num);
  const free = ALL_SEATS.filter((s) => s.stand === from.stand && seatId(s) !== id && !gone.has(seatId(s))).sort((a, b) => away(a) - away(b));
  return free.length ? seatId(free[0]) : null;
}

export function seatPlace(s: Spot): [number, number] {
  // One seat's width of aisle between stands.
  const q = ((s.stand + (s.num + 1) / (PER_ROW + 1)) / STANDS.length) * Math.PI * 2, k = 1.13 + s.row * 0.085;
  return [Math.cos(q) * k, Math.sin(q) * k];
}
export const standAt = (x: number, y: number) => STANDS[Math.floor(((Math.atan2(y, x) / (Math.PI * 2) + 1) % 1) * STANDS.length)];

/** Where the ball ended up, from its stored angle and distance. Distance 1 is the rope, so sixes land in the stands. */
export function landing(b: Pick<BallFacts, 'angle' | 'distance'>): [number, number] | null {
  if (b.angle === null || b.distance === null) return null;
  const q = (b.angle * Math.PI) / 180, dx = Math.sin(q), dy = -Math.cos(q), k = BATTER_Y;
  const rope = -k * dy + Math.sqrt((k * dy) ** 2 - k * k + 1), d = Math.min(b.distance, 1.22) * rope;
  return [dx * d, k + dy * d];
}
