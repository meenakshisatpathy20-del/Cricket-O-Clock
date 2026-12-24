// Estimates shown to fans. Plain arithmetic on the match state, never AI.
import type { MatchState } from '../shared/types.ts';
import { currentInnings } from './rules.ts';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const PAR_PER_OVER = 9.6;

/** Percentage chance that the team batting now wins. An estimate, and always labelled as one. */
export function winChance(s: MatchState): number {
  const inn = currentInnings(s);
  if (s.result) return s.result.winner === inn.team ? 100 : s.result.winner === null ? 50 : 0;
  const left = s.maxOvers * 6 - inn.legal;
  if (s.target !== null) {
    const need = s.target - inn.runs;
    const x = (need / Math.max(1, left)) * 6 - PAR_PER_OVER;
    return Math.round(clamp(100 / (1 + Math.exp(x * 0.5 + (inn.wickets - 4.5) * 0.36)), 1, 99));
  }
  const projected = inn.runs + (left / 6) * PAR_PER_OVER * (1 - inn.wickets * 0.045);
  return Math.round(clamp(100 / (1 + Math.exp(-(projected - PAR_PER_OVER * s.maxOvers) / 16)), 5, 95));
}

/** How tense the match is, dressed up as a heartbeat. Not anyone's real heart rate. */
export function matchPulse(s: MatchState, lastBallRuns = 0, lastWasWicket = false): number {
  if (s.result) return 138;
  const inn = currentInnings(s);
  const left = s.maxOvers * 6 - inn.legal;
  const close = 1 - Math.abs(winChance(s) - 50) / 50;
  const late = clamp(1 - left / (s.maxOvers * 3), 0, 1) * (s.innings === 2 ? 1 : 0.5);
  return Math.round(66 + close * 32 + late * 28 + (lastWasWicket || lastBallRuns === 6 ? 14 : lastBallRuns === 4 ? 8 : 0));
}
