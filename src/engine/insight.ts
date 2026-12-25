// Estimates shown to fans. Plain arithmetic on the match state, never AI.
import type { BallFacts, MatchState } from '../shared/types.ts';
import { advance, currentInnings, newMatch } from './rules.ts';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const chance = (z: number) => 100 / (1 + Math.exp(-z));

/**
 * Percentage chance that the team batting now wins. An estimate, and always labelled as one.
 * The weights were fitted to 5,000 simulated matches (logistic regression); tests/unit/maths.test.ts
 * checks them on other matches: when this says 70%, that team should win about 70% of the time.
 */
export function winChance(s: MatchState): number {
  const inn = currentInnings(s);
  if (s.result) return s.result.winner === inn.team ? 100 : s.result.winner === null ? 50 : 0;
  const left = s.maxOvers * 6 - inn.legal;
  const root = Math.sqrt(Math.max(1, left));
  const p = s.target !== null
    ? chance(1.341 - 0.618 * ((s.target - inn.runs) / root) + 0.682 * root - 0.124 * inn.wickets * (root / 6))
    // The weights are for 10 overs, so other lengths are scaled to match.
    : chance(-5.227 + (0.694 * inn.runs / 10 + 0.538 * (left / 6)) * (10 / s.maxOvers) - 0.162 * inn.wickets * (left / (s.maxOvers * 6)));
  return Math.round(clamp(p, 1, 99));
}

/**
 * Where the first innings is heading. Fitted to 5,000 simulated innings and checked on others in tests/unit/maths.test.ts:
 * typically about 9 runs out at half way, and closer near the end. Null before one over, and in a chase, where the target matters instead.
 */
export function projected(s: MatchState): { runs: number; wickets: number } | null {
  const inn = currentInnings(s);
  if (s.innings === 2 || inn.closed || inn.legal < 6) return null;
  const n = s.maxOvers - inn.legal / 6;
  return { runs: Math.round(inn.runs + Math.max(0, 9.68 * n - 0.186 * n * n - 0.296 * n * inn.wickets)), wickets: Math.round(Math.min(10, inn.wickets + 0.35 * n + 0.0138 * n * inn.wickets)) };
}

export interface Moment { ball: number; chance: number }
/**
 * The chance of the side batting first, after every ball, worked out by replaying the match.
 * `swing` is the ball that moved it most. Null if this phone doesn't hold the match from its first ball.
 */
export function winHistory(match: Pick<MatchState, 'cycle' | 'startSeq' | 'maxOvers'>, balls: (BallFacts & { seq: number })[]): { line: Moment[]; swing: { seq: number; by: number } | null } | null {
  if (!balls.length || balls[0].seq !== match.startSeq + 1) return null;
  let s = newMatch(match.cycle, match.startSeq, match.maxOvers), swing: { seq: number; by: number } | null = null;
  const line: Moment[] = [{ ball: 0, chance: winChance(s) }];
  for (const b of balls) {
    s = advance(s, b);
    const inn = currentInnings(s), chance = s.innings === 1 ? winChance(s) : 100 - winChance(s), by = chance - line[line.length - 1].chance;
    if (!swing || Math.abs(by) > Math.abs(swing.by)) swing = { seq: b.seq, by };
    line.push({ ball: (s.innings - 1) * s.maxOvers * 6 + inn.legal, chance });
  }
  return { line, swing: swing?.by ? swing : null };
}

/** How tense the match is, dressed up as a heartbeat. Not anyone's real heart rate. */
export function matchPulse(s: MatchState, lastBallRuns = 0, lastWasWicket = false): number {
  if (s.result) return 138;
  const inn = currentInnings(s);
  const left = s.maxOvers * 6 - inn.legal;
  const close = 1 - Math.abs(winChance(s) - 50) / 50;
  const late = clamp(1 - left / (s.maxOvers * 3), 0, 1) * (s.innings === 2 ? 1 : 0.5);
  // Two level teams at the start is not tense yet; two level teams near the end is.
  const played = (s.innings - 1) / 2 + inn.legal / (s.maxOvers * 12);
  return Math.round(66 + close * (10 + 24 * played) + late * 28 + (lastWasWicket || lastBallRuns === 6 ? 14 : lastBallRuns === 4 ? 8 : 0));
}
