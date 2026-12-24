// The cricket rules. Pure functions: no database, no clock, no randomness.
// The score is never stored as "the truth"; it can always be rebuilt by replaying the balls.
import { FIXTURES, TEAMS } from '../shared/teams.ts';
import type { BallFacts, Bucket, InningsState, MatchState, Score } from '../shared/types.ts';

export const toOvers = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;

/** Run rate uses real overs: 27 legal balls are 4.5 overs, although they are written "4.3". */
export const runRate = (runs: number, legal: number) => (legal === 0 ? 0 : Math.round((runs / (legal / 6)) * 100) / 100);

export const scoreOf = (inn: InningsState): Score => ({
  runs: inn.runs, wickets: inn.wickets, overs: toOvers(inn.legal), runRate: runRate(inn.runs, inn.legal),
});

export const bucketOf = (runs: number): Bucket => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

export const isLegal = (b: Pick<BallFacts, 'extraType'>) => b.extraType !== 'wide' && b.extraType !== 'noball';

function newInnings(batting: string, bowling: string): InningsState {
  return {
    team: batting, bowlingTeam: bowling, runs: 0, wickets: 0, legal: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    batters: TEAMS[batting].squad.slice(0, 2).map(newBatter), striker: 0, nonStriker: 1,
    // The last five players in the squad bowl, in turn, so nobody bowls two overs in a row.
    bowlers: TEAMS[bowling].squad.slice(6).map((name) => ({ name, legal: 0, runs: 0, wickets: 0, wides: 0, noballs: 0, maidens: 0 })),
    overs: [], partnership: { runs: 0, balls: 0 }, fall: [], closed: false,
  };
}
const newBatter = (name: string) => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });

export function newMatch(cycle: number, startSeq: number, maxOvers: number): MatchState {
  const fixture = cycle % FIXTURES.length;
  const [first, second] = FIXTURES[fixture];
  return { cycle, fixture, seq: startSeq, startSeq, maxOvers, innings: 1, inns: [newInnings(first, second)], target: null, freeHit: false, result: null };
}

/** Moves on if the innings or match is over. Called just before the next ball, so there is never a pause. */
export function prepare(s: MatchState): MatchState {
  if (s.result) return newMatch(s.cycle + 1, s.seq, s.maxOvers);
  const inn = s.inns[s.innings - 1];
  if (!inn.closed) return s;
  return { ...s, innings: 2, target: inn.runs + 1, freeHit: false, inns: [inn, newInnings(inn.bowlingTeam, inn.team)] };
}

export const currentInnings = (s: MatchState) => s.inns[s.innings - 1];
export const bowlerIndex = (inn: InningsState) => Math.floor(inn.legal / 6) % inn.bowlers.length;

/** Applies one ball and returns the new state. The input is not changed. */
export const applyBall = (before: MatchState, ball: BallFacts): MatchState => advance(structuredClone(before), ball);

/** The same, but changes the state it is given. Much faster, for playing out thousands of imagined balls. */
export function advance(before: MatchState, ball: BallFacts): MatchState {
  const s = prepare(before);
  const inn = currentInnings(s);
  const striker = inn.batters[inn.striker];
  const bowler = inn.bowlers[bowlerIndex(inn)];
  const over = Math.floor(inn.legal / 6);
  if (ball.innings !== s.innings || ball.over !== over + 1 || ball.batter !== striker.name || ball.bowler !== bowler.name) {
    throw new Error(`Ball does not follow the match: expected innings ${s.innings} over ${over + 1} ${bowler.name} to ${striker.name}`);
  }
  const legal = isLegal(ball);
  const total = ball.runs + ball.extras;
  // Byes and leg byes are not the bowler's fault. Wides, no-balls and bat runs are.
  const charged = ball.runs + (legal ? 0 : ball.extras);

  s.seq += 1;
  inn.runs += total;
  if (ball.extraType) inn.extras[ball.extraType] += ball.extras;
  inn.overs[over] ??= { runs: 0, wickets: 0, charged: 0 };
  inn.overs[over].runs += total;
  inn.overs[over].charged += charged;

  striker.runs += ball.runs;
  // A wide is not a ball faced. A no-ball is.
  if (ball.extraType !== 'wide') striker.balls += 1;
  if (ball.runs === 4) striker.fours += 1;
  if (ball.runs === 6) striker.sixes += 1;

  bowler.runs += charged;
  if (ball.extraType === 'wide') bowler.wides += 1;
  if (ball.extraType === 'noball') bowler.noballs += 1;
  if (legal) { inn.legal += 1; bowler.legal += 1; }

  inn.partnership.runs += total;
  if (ball.extraType !== 'wide') inn.partnership.balls += 1;

  // Batters swap ends when they physically run an odd number.
  const ran = ball.runs + (ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.extras : 0);
  const swap = () => { [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker]; };
  if (ran % 2 === 1) swap();

  if (ball.isWicket) {
    inn.wickets += 1;
    inn.overs[over].wickets += 1;
    if (ball.wicketType !== 'run out') bowler.wickets += 1;
    striker.out = ball.wicketType!;
    inn.fall.push({ wicket: inn.wickets, runs: inn.runs, overs: toOvers(inn.legal), batter: striker.name });
    inn.partnership = { runs: 0, balls: 0 };
    if (inn.wickets < 10) {
      inn.batters.push(newBatter(TEAMS[inn.team].squad[inn.batters.length]));
      inn.striker = inn.batters.length - 1;
    }
  }
  if (legal && inn.legal % 6 === 0) {
    if (inn.overs[over].charged === 0) bowler.maidens += 1;
    swap();
  }
  // After a no-ball the next ball is a free hit, and it stays one if that ball is a wide or no-ball.
  s.freeHit = ball.extraType === 'noball' || (s.freeHit && !legal);

  const chased = s.target !== null && inn.runs >= s.target;
  inn.closed = inn.wickets === 10 || inn.legal === s.maxOvers * 6 || chased;
  if (inn.closed && s.innings === 2) s.result = resultOf(s);
  return s;
}

function resultOf(s: MatchState): MatchState['result'] {
  const [a, b] = s.inns;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (b.runs > a.runs) return { winner: b.team, text: `${TEAMS[b.team].name} won by ${plural(10 - b.wickets, 'wicket')}` };
  if (b.runs < a.runs) return { winner: a.team, text: `${TEAMS[a.team].name} won by ${plural(a.runs - b.runs, 'run')}` };
  return { winner: null, text: 'Match tied' };
}

/** Rebuilds a match from nothing but its balls. */
export const replay = (cycle: number, startSeq: number, maxOvers: number, balls: BallFacts[]) =>
  balls.reduce(applyBall, newMatch(cycle, startSeq, maxOvers));
