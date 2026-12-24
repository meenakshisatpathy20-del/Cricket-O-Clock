// Which overs can still be predicted. Pure, so the server and the browser agree.
import type { Bucket, MatchState } from '../shared/types.ts';
import { BUCKETS } from '../shared/types.ts';
import { bucketOf, currentInnings } from './rules.ts';

export interface OverRef { cycle: number; innings: 1 | 2; over: number }

/** The next over to be bowled, as far as we can know. */
export function nextOver(s: MatchState): OverRef {
  const inn = currentInnings(s);
  if (s.result) return { cycle: s.cycle + 1, innings: 1, over: 1 };
  if (!inn.closed && inn.overs.length < s.maxOvers) return { cycle: s.cycle, innings: s.innings, over: inn.overs.length + 1 };
  return s.innings === 1 ? { cycle: s.cycle, innings: 2, over: 1 } : { cycle: s.cycle + 1, innings: 1, over: 1 };
}

/** Works out which run of the match a request means, or null if that over has started. */
export function openOver(s: MatchState, innings: 1 | 2, over: number): OverRef | null {
  if (over < 1 || over > s.maxOvers) return null;
  if (s.result) return { cycle: s.cycle + 1, innings, over };
  const inn = currentInnings(s);
  if (innings > s.innings) return { cycle: s.cycle, innings, over };
  if (innings === s.innings) return !inn.closed && over > inn.overs.length ? { cycle: s.cycle, innings, over } : null;
  // The first over of the next match opens during the last over of this one.
  const next = nextOver(s);
  return next.cycle > s.cycle && over === 1 && innings === 1 ? next : null;
}

export function pointsFor(bucket: Bucket, overRuns: number): number {
  const away = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketOf(overRuns)));
  return away === 0 ? 10 : away === 1 ? 3 : 0;
}

/** Legal balls until the next over starts and predictions for it lock. */
export function ballsToLock(s: MatchState): number {
  const inn = currentInnings(s);
  return s.result || inn.closed ? 0 : (6 - (inn.legal % 6)) % 6;
}
