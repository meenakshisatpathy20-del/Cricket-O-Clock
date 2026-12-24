// Who has done most in this match? One simple, open rule: a run is worth 1 and a wicket 20.
// It only picks the shortlist. The fans choose the player of the match.
import type { MatchState } from '../shared/types.ts';
import { toOvers } from './rules.ts';

export interface Performer { name: string; team: string; impact: number; line: string }
export function performers(s: MatchState): Performer[] {
  const all = new Map<string, { name: string; team: string; impact: number; parts: string[] }>();
  const add = (name: string, team: string, impact: number, part: string) => {
    const p = all.get(name) ?? { name, team, impact: 0, parts: [] };
    p.impact += impact; p.parts.push(part); all.set(name, p);
  };
  for (const inn of s.inns) {
    for (const b of inn.batters) if (b.balls > 0) add(b.name, inn.team, b.runs, `${b.runs} off ${b.balls}`);
    for (const b of inn.bowlers) if (b.wickets > 0) add(b.name, inn.bowlingTeam, b.wickets * 20, `${b.wickets}/${b.runs} in ${toOvers(b.legal)}`);
  }
  return [...all.values()].map(({ parts, ...p }) => ({ ...p, line: parts.join(', ') })).sort((a, b) => b.impact - a.impact || a.name.localeCompare(b.name));
}
/** The five best so far, plus anyone who already has votes, so no vote is ever hidden. */
export function shortlist(s: MatchState, votes: Record<string, number>): Performer[] {
  return performers(s).filter((p, i) => (i < 5 && p.impact > 0) || votes[p.name]);
}
/** Everyone level on the most votes. */
export function mostVoted(votes: Record<string, number>): { names: string[]; votes: number } | null {
  const most = Math.max(0, ...Object.values(votes));
  return most ? { names: Object.keys(votes).filter((n) => votes[n] === most).sort(), votes: most } : null;
}
