// "If only…": go back to one ball, change what happened, and play the rest many times to see how the match shifts.
// Possible because the match is just a list of balls: any moment can be rebuilt exactly.
import type { BallFacts, MatchState } from '../shared/types.ts';
import { advance, currentInnings, newMatch, prepare } from './rules.ts';
import { nextBall, type Outcome } from './simulator.ts';

export interface Futures { wins: number; ties: number; played: number; runs: number }

const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };

/** The match exactly as it stood just before this ball. */
export function before(match: Pick<MatchState, 'cycle' | 'startSeq' | 'maxOvers'>, balls: (BallFacts & { seq: number })[], seq: number): MatchState {
  return prepare(balls.filter((b) => b.seq < seq).reduce(advance, newMatch(match.cycle, match.startSeq, match.maxOvers)));
}

/** The same ball with a different outcome. The rules still apply, so on a free hit a wicket can only be a run out. */
export const change = (at: MatchState, outcome: Outcome): BallFacts => nextBall(at, seeded(7), outcome);

/**
 * Plays `count` futures from the ball onwards. Future number 12 uses the same luck in both versions of the match,
 * so the difference between them comes from the changed ball and not from chance.
 */
export function playOn(at: MatchState, ball: BallFacts, from: number, count: number): Futures {
  const team = currentInnings(at).team, total: Futures = { wins: 0, ties: 0, played: 0, runs: 0 };
  const start = advance(structuredClone(at), ball);
  for (let i = from; i < from + count; i++) {
    const luck = seeded(i * 7919 + 13);
    let s = structuredClone(start);
    while (!s.result) s = advance(s, nextBall(s, luck));
    total.played++;
    if (s.result.winner === team) total.wins++; else if (!s.result.winner) total.ties++;
    total.runs += s.inns.find((x) => x.team === team)!.runs;
  }
  return total;
}

/** "Play this ball": how far from perfect the swing was, in milliseconds, decides the shot. null means no swing. */
export const TIMING: [number, Outcome][] = [[40, '6'], [90, '4'], [150, '1'], [230, '0']];
export function swing(errorMs: number | null, freeHit: boolean): Outcome {
  const shot = errorMs !== null && TIMING.find(([within]) => Math.abs(errorMs) <= within);
  // Too far out is a miss and the ball hits the stumps, but nobody can be bowled off a free hit.
  return shot ? shot[1] : freeHit ? '0' : 'wicket';
}
