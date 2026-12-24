// Estimates shown to fans. Plain arithmetic on the match state, never AI.
import type { MatchState } from '../shared/types.ts';
import { currentInnings } from './rules.ts';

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
