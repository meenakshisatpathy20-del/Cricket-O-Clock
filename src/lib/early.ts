// The score at the moment the page is asked for, so it is already in the first HTML, before any JavaScript runs.
import type { MatchState } from '../shared/types.ts';

export async function earlyScore(matchId: string): Promise<MatchState | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/matches/${encodeURIComponent(matchId)}`, { cache: 'no-store', signal: AbortSignal.timeout(800) });
    return res.ok ? (await res.json()).state : null;
  } catch { return null; } // The page still works without it.
}
