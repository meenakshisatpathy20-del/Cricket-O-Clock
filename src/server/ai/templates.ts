// Built-in wording. Every ball gets one of these at once, so the feed never waits for the AI.
import { toOvers } from '../../engine/rules.ts';
import type { BallFacts, Highlight, InningsState } from '../../shared/types.ts';
import { TEAMS } from '../../shared/teams.ts';

const EXTRA = { wide: 'Wide', noball: 'No-ball', bye: 'Byes', legbye: 'Leg byes' } as const;
const runs = (n: number) => `${n} run${n === 1 ? '' : 's'}`;
const where = (b: BallFacts) => (b.zone ? (b.zone === 'fine leg' || b.zone === 'square leg' ? ` towards ${b.zone}` : ` to ${b.zone}`) : '');

export function templateLine(b: BallFacts): string {
  if (b.isWicket) {
    const how = { bowled: `${b.batter} is bowled by ${b.bowler}!`, caught: `${b.batter} is caught${b.zone ? ` at ${b.zone}` : ''}!`, lbw: `${b.batter} is lbw to ${b.bowler}!`, 'run out': `${b.batter} is run out!`, stumped: `${b.batter} is stumped!` }[b.wicketType!];
    return `OUT! ${how}`;
  }
  if (b.extraType === 'noball') return `No-ball${b.runs ? `, and ${b.batter} adds ${runs(b.runs)}${where(b)}` : ''}. Free hit next.`;
  if (b.extraType) return b.extraType === 'wide' ? `Wide from ${b.bowler}. One extra.` : `${EXTRA[b.extraType]}: ${b.extras} to the total.`;
  if (b.runs === 6) return `SIX! ${b.batter} sends it over the rope${b.zone ? ` at ${b.zone}` : ''}.`;
  if (b.runs === 4) return `FOUR! ${b.batter} finds the rope${b.zone ? ` at ${b.zone}` : ''}.`;
  if (b.runs === 0) return `Dot ball. Breathe. ${b.bowler} wins that one.`;
  return `${b.batter} takes ${runs(b.runs)}${where(b)}.`;
}

export const bestBatter = (inn: InningsState) => [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
export const bestBowler = (inn: InningsState) => [...inn.bowlers].filter((b) => b.legal + b.wides + b.noballs > 0).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || b.legal - a.legal)[0];

/** Three highlights worked out by code. The AI may reword them but not change a number. */
export function templateSummary(inn: InningsState, balls: (BallFacts & { seq: number })[]): { headline: string; highlights: Highlight[] } {
  const bat = bestBatter(inn), bowl = bestBowler(inn);
  const top = Math.max(...inn.overs.map((o) => o.runs));
  const over = inn.overs.findIndex((o) => o.runs === top) + 1;
  const seqs = (f: (b: BallFacts) => boolean) => balls.filter((b) => b.innings === balls[0].innings && f(b)).map((b) => b.seq);
  return {
    headline: `${TEAMS[inn.team].name} finish on ${inn.runs}/${inn.wickets} in ${toOvers(inn.legal)} overs.`,
    highlights: [
      { text: `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls.`, seqs: seqs((b) => b.batter === bat.name && b.extraType !== 'wide') },
      { text: `${bowl.name} took ${bowl.wickets}/${bowl.runs} in ${toOvers(bowl.legal)} overs.`, seqs: seqs((b) => b.bowler === bowl.name) },
      { text: `Over ${over} was the biggest, worth ${runs(top)}.`, seqs: seqs((b) => b.over === over) },
    ],
  };
}
