// Turns the match into plain sentences with exact numbers. "Ask the match" may use nothing else.
import { bowlerIndex, currentInnings, runRate, toOvers } from '../../engine/rules.ts';
import { projected, winChance } from '../../engine/insight.ts';
import { TEAMS } from '../../shared/teams.ts';
import type { Ball, InningsState, MatchState } from '../../shared/types.ts';
import { bestBatter, bestBowler } from './templates.ts';

export interface Fact { id: string; text: string }
const s = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const name = (code: string) => TEAMS[code].name;

export function buildFacts(m: MatchState, balls: Ball[], results: { text: string; first: string; second: string }[] = []): Fact[] {
  const facts: Fact[] = [];
  const add = (id: string, text: string) => facts.push({ id, text });
  const inn = currentInnings(m);
  add('score', `${name(inn.team)} are ${inn.runs}/${inn.wickets} after ${toOvers(inn.legal)} overs, at ${runRate(inn.runs, inn.legal).toFixed(2)} runs an over.`);
  if (m.result) {
    add('result', `The match is over: ${m.result.text}.`);
    for (const id of ['at_crease', 'bowling_now']) add(id, `Nobody is batting or bowling right now, because the match is over: ${m.result.text}.`);
  } else {
    const left = m.maxOvers * 6 - inn.legal;
    if (m.target !== null) {
      const need = m.target - inn.runs;
      add('chase', `${name(inn.team)} need ${s(need, 'run')} from ${s(left, 'ball')} to win. The target is ${m.target} and the required rate is ${runRate(need, left).toFixed(2)}.`);
    } else add('chase', `This is the first innings, so there is no target yet. ${s(left, 'ball')} left in the innings.`);
    add('winner', `The match is still going. Our estimate puts ${name(inn.team)}'s chance of winning at ${winChance(m)}%.`);
    const p = projected(m), one = m.inns[0];
    add('projected', p ? `${name(inn.team)} are heading for about ${p.runs}/${p.wickets}. That is our estimate from how simulated innings finish.` : m.target !== null ? `${name(one.team)} finished on ${one.runs}/${one.wickets}, so ${name(inn.team)} need ${m.target} to win.` : inn.closed ? `${name(inn.team)} finished on ${inn.runs}/${inn.wickets}.` : 'It is too early to say where this innings is heading. An estimate starts after the first over.');
    const st = inn.batters[inn.striker], ns = inn.batters[inn.nonStriker];
    add('at_crease', inn.closed ? 'The innings has just ended.' : `At the crease: ${st.name} on strike with ${st.runs} off ${st.balls}, and ${ns.name} with ${ns.runs} off ${ns.balls}.`);
    if (inn.closed) add('bowling_now', 'Nobody is bowling right now. The innings has just ended.'); else { const w = inn.bowlers[bowlerIndex(inn)]; add('bowling_now', `${w.name} has the ball for ${name(inn.bowlingTeam)}, with ${w.wickets}/${w.runs} in ${toOvers(w.legal)} overs.`); }
    add('partnership', `The current partnership is ${s(inn.partnership.runs, 'run')} off ${s(inn.partnership.balls, 'ball')}.`);
  }
  add('format', `This is a simulated ${m.maxOvers}-over match between ${name(m.inns[0].team)} and ${name(m.inns[0].bowlingTeam)}. ${name(m.inns[0].team)} batted first.`);

  const all = m.inns.flatMap((i) => i.batters);
  const best = Math.max(...all.map((b) => b.runs));
  const tops = all.filter((b) => b.runs === best);
  if (best <= 0) add('top_scorer', 'Nobody has scored a run off the bat yet.');
  else add('top_scorer', tops.length === 1 ? `The top scorer of the match is ${tops[0].name} with ${best} off ${s(tops[0].balls, 'ball')} (${s(tops[0].fours, 'four')}, ${s(tops[0].sixes, 'six').replace('sixs', 'sixes')}).` : `The top scorers are level on ${best}: ${tops.map((t) => t.name).join(', ')}.`);
  const bowlers = m.inns.map(bestBowler).filter(Boolean).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  add('best_bowler', bowlers[0]?.wickets ? `The best bowling figures are ${bowlers[0].name}'s ${bowlers[0].wickets}/${bowlers[0].runs} in ${toOvers(bowlers[0].legal)} overs.` : 'No bowler has taken a wicket yet.');
  const count = (f: (b: Ball) => boolean) => balls.filter(f).length;
  const n6 = count((b) => b.runs === 6);
  add('boundaries', `The match has had ${s(count((b) => b.runs === 4), 'four')} and ${n6} ${n6 === 1 ? 'six' : 'sixes'} so far.`);
  add('dots', `There have been ${s(count((b) => b.totalRuns === 0), 'dot ball')} in the match.`);
  for (const [id, word, plural, get] of [['most_sixes', 'six', 'sixes', (b: { sixes: number }) => b.sixes], ['most_fours', 'four', 'fours', (b: { fours: number }) => b.fours]] as const) {
    const most = Math.max(...all.map((b) => get(b)));
    add(id, most ? `Most ${plural} in the match: ${all.filter((b) => get(b) === most).map((b) => b.name).join(', ')} with ${most} ${most === 1 ? word : plural}.` : `Nobody has hit a ${word} yet.`);
  }
  const ducks = all.filter((b) => b.out && b.runs === 0);
  add('ducks', ducks.length ? `${s(ducks.length, 'batter')} out for a duck: ${ducks.map((b) => b.name).join(', ')}.` : 'Nobody is out for a duck.');
  // One over is the least that makes an economy rate meaningful.
  const economy = m.inns.flatMap((i) => i.bowlers).filter((b) => b.legal >= 6).sort((a, b) => a.runs / a.legal - b.runs / b.legal)[0];
  add('best_economy', !economy ? 'No bowler has finished an over yet, so there is no economy rate to compare.' : `The best economy rate is ${economy.name}'s ${runRate(economy.runs, economy.legal).toFixed(2)} from ${toOvers(economy.legal)} overs.`);
  const finished = Math.floor(inn.legal / 6);
  if (finished) {
    const o = inn.overs[finished - 1];
    add('last_over', `The last completed over, over ${finished}, was bowled by ${inn.bowlers[(finished - 1) % inn.bowlers.length].name} and gave ${s(o.runs, 'run')} and ${s(o.wickets, 'wicket')}.`);
  } else if (m.innings === 2) {
    // The chase has just begun, so the last over anyone bowled was in the first innings.
    const no = m.inns[0].overs.length, o = m.inns[0].overs[no - 1];
    add('last_over', `The last over bowled was over ${no} of innings 1, which gave ${s(o.runs, 'run')} and ${s(o.wickets, 'wicket')}. The first over of the chase isn't finished yet.`);
  } else add('last_over', 'The first over of the match is not finished yet.');
  for (let n = 2; n <= Math.min(5, finished); n++) {
    const some = inn.overs.slice(finished - n, finished), sum = (k: 'runs' | 'wickets') => some.reduce((a, o) => a + o[k], 0);
    add(`last_${n}_overs`, `In their last ${n} completed overs (${finished - n + 1} to ${finished}), ${name(inn.team)} made ${s(sum('runs'), 'run')} and lost ${s(sum('wickets'), 'wicket')}.`);
  }
  for (const code of [m.inns[0].team, m.inns[0].bowlingTeam]) add(`squad_${code}`, `The ${name(code)} squad: ${TEAMS[code].squad.join(', ')}.`);
  const stands = m.inns.flatMap((i) => [...i.fall.map((f, x) => ({ team: i.team, wicket: f.wicket, runs: f.runs - (i.fall[x - 1]?.runs ?? 0) })), ...(i.wickets < 10 ? [{ team: i.team, wicket: i.wickets + 1, runs: i.partnership.runs }] : [])]);
  const stand = stands.sort((a, b) => b.runs - a.runs)[0];
  add('best_stand', !stand?.runs ? 'No partnership has scored a run yet.' : `The biggest partnership of the match is ${s(stand.runs, 'run')}, by ${name(stand.team)} for wicket ${stand.wicket}.`);
  const recent = balls.slice(-6);
  const newest = recent.at(-1);
  add('last_ball', !newest ? 'No ball has been bowled in this match yet.' : `The last ball was ${newest.over - 1}.${newest.ballInOver}, ${newest.bowler} to ${newest.batter}: ${newest.isWicket ? 'a wicket' : `${s(newest.totalRuns, 'run')}${newest.extraType ? ` (${newest.extraType === 'noball' ? 'no-ball' : newest.extraType === 'legbye' ? 'leg bye' : newest.extraType})` : ''}`}.`);
  add('last_balls', !recent.length ? 'No ball has been bowled in this match yet.' : `The last ${s(recent.length, 'ball')}: ${recent.map((b) => (b.isWicket ? 'wicket' : b.extraType ? `${b.totalRuns} (${b.extraType === 'noball' ? 'no-ball' : b.extraType === 'legbye' ? 'leg bye' : b.extraType})` : b.totalRuns)).join(', ')}.`);

  m.inns.forEach((i, n) => innings(i, n + 1));
  function innings(i: InningsState, no: number) {
    const k = `inn${no}`;
    const wideRuns = i.extras.wide + i.extras.noball + i.extras.bye + i.extras.legbye;
    add(`${k}_total`, `Innings ${no}: ${name(i.team)} ${i.closed ? 'finished on' : 'are on'} ${i.runs}/${i.wickets} in ${toOvers(i.legal)} overs.`);
    add(`${k}_extras`, `${name(i.team)} have received ${s(wideRuns, 'extra')}: ${i.extras.wide} from wides, ${i.extras.noball} from no-balls, ${s(i.extras.bye, 'bye')} and ${s(i.extras.legbye, 'leg bye')}.`);
    add(`${k}_top`, bestBatter(i).runs <= 0 ? `Nobody has scored a run off the bat for ${name(i.team)} yet.` : `${name(i.team)}'s top scorer is ${bestBatter(i).name} with ${bestBatter(i).runs} off ${bestBatter(i).balls}.`);
    i.batters.forEach((b, x) => add(`${k}_bat${x + 1}`, `${b.name} (${name(i.team)}) scored ${s(b.runs, 'run')} off ${s(b.balls, 'ball')} with ${s(b.fours, 'four')} and ${b.sixes} sixes, strike rate ${b.balls ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0'}, ${b.out ? `out ${b.out}` : 'not out'}.`));
    i.bowlers.filter((b) => b.legal + b.wides + b.noballs > 0).forEach((b, x) => add(`${k}_bowl${x + 1}`, `${b.name} (${name(i.bowlingTeam)}) has bowled ${toOvers(b.legal)} overs for ${s(b.runs, 'run')} and ${s(b.wickets, 'wicket')}, economy ${runRate(b.runs, b.legal).toFixed(2)}.`));
    i.overs.forEach((o, x) => add(`${k}_over${x + 1}`, `Over ${x + 1} of innings ${no} ${!i.closed && x === i.overs.length - 1 && i.legal % 6 ? 'has given' : 'gave'} ${s(o.runs, 'run')} and ${s(o.wickets, 'wicket')}.`));
    const most = Math.max(0, ...i.overs.map((o) => o.runs));
    add(`${k}_best_over`, !i.overs.length ? `No ball has been bowled in innings ${no} yet.` : `The biggest over of innings ${no} is over ${i.overs.findIndex((o) => o.runs === most) + 1}, with ${s(most, 'run')}.`);
    const f = i.fall.at(-1);
    add(`${k}_last_wicket`, f ? `${name(i.team)}'s last wicket to fall was ${f.batter}, ${i.batters.find((b) => b.name === f.batter)!.out}, wicket ${f.wicket} at ${f.runs} runs in ${f.overs} overs.` : `${name(i.team)} have not lost a wicket.`);
  }
  results.slice(0, 3).forEach((r, i) => add(`past${i + 1}`, `Earlier match, ${name(r.first)} v ${name(r.second)}: ${r.text}.`));
  return facts;
}
