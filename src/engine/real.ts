// Adds up a real match, ball by ball. Pure functions, apart from our simulator's rules: in a real match the captain chooses
// who bats and bowls next, so the data tells us and we never guess. Data: cricsheet.org (Open Data Commons Attribution License).
export interface RealBall {
  over: number; batter: string; nonStriker: string; bowler: string;
  /** Runs off the bat, then each kind of extra. */
  bat: number; wide?: number; noball?: number; bye?: number; legbye?: number; penalty?: number;
  /** Four or six runs that were all run, not hit to the rope. */
  ran?: boolean;
  outs?: { who: string; how: string }[];
}
export interface RealInnings { team: string; bowling: string; target?: number; balls: RealBall[] }
export interface RealMatch { id: string; title: string; date: string; ground: string; best: string[]; official: string; overs: number; innings: RealInnings[] }

const NOT_A_WICKET = ['retired hurt', 'retired not out'], NOT_THE_BOWLERS = ['run out', 'obstructing the field', 'timed out', 'hit the ball twice', 'retired out', ...NOT_A_WICKET];
export const totalOf = (b: RealBall) => b.bat + (b.wide ?? 0) + (b.noball ?? 0) + (b.bye ?? 0) + (b.legbye ?? 0) + (b.penalty ?? 0);
export const isLegalBall = (b: RealBall) => !b.wide && !b.noball;
export const wicketsIn = (b: RealBall) => (b.outs ?? []).filter((o) => !NOT_A_WICKET.includes(o.how)).length;

export interface Batter { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null }
export interface Bowler { name: string; legal: number; runs: number; wickets: number }
export interface Card { runs: number; wickets: number; legal: number; batters: Batter[]; bowlers: Bowler[]; overs: number[] }

export function addUp(balls: RealBall[]): Card {
  const c: Card = { runs: 0, wickets: 0, legal: 0, batters: [], bowlers: [], overs: [] };
  const batter = (name: string) => c.batters.find((b) => b.name === name) ?? (c.batters.push({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null }), c.batters.at(-1)!);
  const bowler = (name: string) => c.bowlers.find((b) => b.name === name) ?? (c.bowlers.push({ name, legal: 0, runs: 0, wickets: 0 }), c.bowlers.at(-1)!);
  for (const b of balls) {
    const at = batter(b.batter), by = bowler(b.bowler), legal = isLegalBall(b), total = totalOf(b);
    batter(b.nonStriker);
    c.runs += total; c.wickets += wicketsIn(b); c.overs[b.over - 1] = (c.overs[b.over - 1] ?? 0) + total;
    at.runs += b.bat;
    if (!b.wide) at.balls++;
    if (!b.ran && b.bat === 4) at.fours++;
    if (!b.ran && b.bat === 6) at.sixes++;
    by.runs += b.bat + (b.wide ?? 0) + (b.noball ?? 0);
    if (legal) { c.legal++; by.legal++; }
    for (const o of b.outs ?? []) { batter(o.who).out = o.how; if (!NOT_THE_BOWLERS.includes(o.how)) by.wickets++; }
  }
  return c;
}

/** Who won, worked out only from the balls. */
export function winnerOf(m: Pick<RealMatch, 'innings'>): string {
  const [a, b] = m.innings.map((i) => addUp(i.balls)), many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (a.runs === b.runs) return 'Match tied';
  return a.runs > b.runs ? `${m.innings[0].team} won by ${many(a.runs - b.runs, 'run')}` : `${m.innings[1].team} won by ${many(10 - b.wickets, 'wicket')}`;
}

const HOW: Record<string, string> = { 'caught and bowled': 'caught and bowled', lbw: 'lbw', 'run out': 'run out', stumped: 'stumped', bowled: 'bowled', caught: 'caught', 'hit wicket': 'hit wicket' };
/** One plain line per ball. No AI here: these are real people, so we say only what the data says. */
export function lineFor(b: RealBall): string {
  const out = b.outs?.[0], extra = b.wide ? `${b.wide > 1 ? `${b.wide} wides` : 'wide'}` : b.noball ? `no-ball${b.bat ? `, ${b.bat} off the bat` : ''}` : b.bye ? `${b.bye} bye${b.bye > 1 ? 's' : ''}` : b.legbye ? `${b.legbye} leg bye${b.legbye > 1 ? 's' : ''}` : '';
  const runs = b.bat === 6 && !b.ran ? 'SIX' : b.bat === 4 && !b.ran ? 'FOUR' : b.bat === 0 ? 'no run' : `${b.bat} run${b.bat > 1 ? 's' : ''}`;
  return `${b.bowler} to ${b.batter}: ${out ? `${NOT_A_WICKET.includes(out.how) ? '' : 'OUT! '}${out.who}, ${HOW[out.how] ?? out.how}` : extra || runs}`;
}
