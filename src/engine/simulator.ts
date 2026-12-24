// Decides what happens on the next ball. The rules engine then works out what it means.
import type { BallFacts, MatchState, WicketType } from '../shared/types.ts';
import { bowlerIndex, currentInnings, prepare } from './rules.ts';

export const OUTCOMES = ['0', '1', '2', '3', '4', '6', 'wicket', 'wide', 'noball', 'bye', 'legbye'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** name, start and end angle in degrees. 0 is straight back past the bowler, clockwise is the off side for a right-hander. */
const ZONES: [string, number, number, number][] = [
  ['long-off', 5, 35, 2], ['cover', 35, 75, 4], ['point', 75, 115, 3], ['third', 115, 165, 1],
  ['fine leg', 195, 245, 2], ['square leg', 245, 285, 2], ['midwicket', 285, 325, 4], ['long-on', 325, 355, 3],
];
export const ZONE_NAMES = ZONES.map((z) => z[0]);

function pick<T>(items: readonly T[], weight: (t: T) => number, rng: () => number): T {
  let x = rng() * items.reduce((a, t) => a + weight(t), 0);
  for (const t of items) if ((x -= weight(t)) < 0) return t;
  return items[items.length - 1];
}

function weights(s: MatchState): Record<Outcome, number> {
  const inn = currentInnings(s);
  const left = s.maxOvers * 6 - inn.legal;
  const w: Record<Outcome, number> = { '0': 34, '1': 35, '2': 8, '3': 0.6, '4': 12, '6': 6, wicket: 5.6, wide: 3, noball: 0.9, bye: 0.6, legbye: 1.3 };
  const attack = (k: number) => { w['4'] *= k; w['6'] *= k * k; w.wicket *= k; };
  if (inn.legal < s.maxOvers * 6 * 0.3) attack(1.15);
  if (left <= 18) attack(1.3);
  // A new batter needs time to settle, and the lower order bats less well. So wickets really matter.
  if (inn.batters[inn.striker].balls < 5) { w['4'] *= 0.5; w['6'] *= 0.35; w['0'] *= 1.35; }
  if (inn.striker >= 6) { w['4'] *= 0.55; w['6'] *= 0.45; w.wicket *= 1.8; w['0'] *= 1.3; }
  if (s.target !== null && left > 0) {
    const need = ((s.target - inn.runs) / left) * 6;
    attack(Math.min(1.5, Math.max(0.75, need / 9.5)));
  }
  // Each over has its own mood, so reading the game beats always choosing the middle bucket.
  const mood = Math.sin((s.cycle * 7 + s.innings * 13 + Math.floor(inn.legal / 6) * 5) * 1.7);
  attack(1 + mood * 0.35);
  return w;
}

export function nextBall(before: MatchState, rng: () => number = Math.random, forced?: Outcome): BallFacts {
  const s = prepare(before);
  const inn = currentInnings(s);
  const w = weights(s);
  const outcome = forced ?? pick(OUTCOMES, (o) => w[o], rng);
  const ball: BallFacts = {
    innings: s.innings, over: Math.floor(inn.legal / 6) + 1, ballInOver: (inn.legal % 6) + 1,
    batter: inn.batters[inn.striker].name, nonStriker: inn.batters[inn.nonStriker].name, bowler: inn.bowlers[bowlerIndex(inn)].name,
    runs: 0, extras: 0, extraType: null, isWicket: false, wicketType: null, freeHit: s.freeHit, zone: null, angle: null, distance: null,
  };
  if (outcome === 'wicket') {
    // On a free hit the batter can only be run out.
    const types: [WicketType, number][] = s.freeHit ? [['run out', 1]] : [['caught', 56], ['bowled', 21], ['lbw', 11], ['run out', 8], ['stumped', 4]];
    ball.isWicket = true;
    ball.wicketType = pick(types, (t) => t[1], rng)[0];
    if (ball.wicketType === 'caught') place(ball, rng, 0.8);
  } else if (outcome === 'wide') { ball.extraType = 'wide'; ball.extras = 1;
  } else if (outcome === 'noball') {
    ball.extraType = 'noball'; ball.extras = 1;
    ball.runs = pick([0, 1, 2, 4, 6], (r) => ({ 0: 5, 1: 3, 2: 1, 4: 1, 6: 1 })[r as 0], rng);
    if (ball.runs) place(ball, rng);
  } else if (outcome === 'bye' || outcome === 'legbye') { ball.extraType = outcome; ball.extras = pick([1, 2, 4], (r) => ({ 1: 8, 2: 2, 4: 1 })[r as 1], rng);
  } else { ball.runs = Number(outcome); place(ball, rng); }
  return ball;
}

function place(ball: BallFacts, rng: () => number, reach?: number) {
  const [zone, from, to] = pick(ZONES, (z) => z[3], rng);
  ball.zone = zone;
  ball.angle = Math.round(from + rng() * (to - from));
  // 1.0 is the rope.
  const base = reach ?? (ball.runs === 6 ? 1.12 : ball.runs === 4 ? 1 : ball.runs === 0 ? 0.25 : ball.runs === 1 ? 0.55 : 0.82);
  ball.distance = Math.round((base + (ball.runs === 4 || ball.runs === 6 ? 0 : rng() * 0.12)) * 100) / 100;
}
