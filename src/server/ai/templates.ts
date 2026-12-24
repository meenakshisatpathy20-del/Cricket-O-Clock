// Built-in wording. Every ball gets one of these at once, so the feed never waits for the AI.
import { toOvers } from '../../engine/rules.ts';
import type { BallFacts, Highlight, InningsState } from '../../shared/types.ts';
import { TEAMS } from '../../shared/teams.ts';

const EXTRA = { bye: 'Byes', legbye: 'Leg byes' } as const;
const runs = (n: number) => `${n} run${n === 1 ? '' : 's'}`;
const where = (b: BallFacts) => (b.zone ? (b.zone === 'fine leg' || b.zone === 'square leg' ? ` towards ${b.zone}` : ` to ${b.zone}`) : '');

/** Several ways to say each thing, chosen by the ball's own position, so the feed does not repeat itself. */
export function templateLine(b: BallFacts): string {
  const say = (...lines: string[]) => lines[(b.over * 7 + b.ballInOver * 3 + b.innings) % lines.length];
  const bat = b.batter, bowl = b.bowler, at = b.zone ? ` at ${b.zone}` : '';
  if (b.isWicket) {
    return {
      bowled: say(`OUT! ${bat} is bowled by ${bowl}!`, `OUT! ${bowl} hits the stumps and ${bat} has to go!`),
      caught: say(`OUT! ${bat} is caught${at}!`, `OUT! Safe hands${at}, and ${bat} is gone!`),
      lbw: `OUT! ${bat} is lbw to ${bowl}!`, 'run out': `OUT! ${bat} is run out! Hearts in mouths.`, stumped: `OUT! ${bat} is stumped off ${bowl}!`,
    }[b.wicketType!];
  }
  if (b.extraType === 'noball') return `No-ball${b.runs ? `, and ${bat} adds ${runs(b.runs)}${where(b)}` : ''}. Free hit next.`;
  if (b.extraType === 'wide') return say(`Wide from ${bowl}. One extra.`, `${bowl} strays wide, and that's a free run.`);
  if (b.extraType) return `${EXTRA[b.extraType]}: ${b.extras} to the total, none to ${bat}.`;
  if (b.runs === 6) return say(`SIX! ${bat} sends it over the rope${at}.`, `SIX! That's gone! ${bat} clears the rope${at}.`, `SIX! ${bat} goes big${at}, and the crowd is up!`);
  if (b.runs === 4) return say(`FOUR! ${bat} finds the rope${at}.`, `FOUR! ${bat} beats the field${at}.`, `FOUR! No stopping that from ${bat}${at ? `,${at}` : ''}.`);
  if (b.runs === 0) return say(`Dot ball. Breathe. ${bowl} wins that one.`, `${bat} can't get it away. Dot ball.`, `Nothing there for ${bat}. The pressure builds.`, `${bowl} keeps ${bat} quiet.`, `No run. ${bat} waits for the next one.`);
  if (b.runs === 1) return say(`${bat} takes ${runs(1)}${where(b)}.`, `A quick single for ${bat}${where(b)}.`, `${bat} nudges it${where(b)} and they jog through for one.`);
  return say(`${bat} takes ${runs(b.runs)}${where(b)}.`, `Good running! ${bat} collects ${b.runs}${where(b)}.`);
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
