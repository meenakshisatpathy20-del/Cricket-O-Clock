// Turns Cricsheet's files into the small ones the "Real finals" page reads, and checks our adding-up on every real T20 it is given.
//   npx tsx scripts/real-finals.ts <folder of men's T20 files> <folder of women's T20 files>
// Files from https://cricsheet.org/downloads/ (t20s_male_json.zip and t20s_female_json.zip), Open Data Commons Attribution License.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { addUp, winnerOf, type RealBall, type RealMatch } from '../src/engine/real.ts';
const OUT = new URL('../public/finals/', import.meta.url), CUP = /^(ICC (Men's |Women's )?(T20 World Cup|World Twenty20|World T20)|(Women's )?World T20|Women's World Twenty20)$/;
mkdirSync(OUT, { recursive: true });
let checked = 0, agree = 0, balls = 0; const wrong: string[] = [], list: object[] = [];
for (const [side, folder] of [['Men', process.argv[2]], ['Women', process.argv[3]]]) for (const file of readdirSync(folder).filter((f) => f.endsWith('.json'))) {
  const { info, innings } = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')), o = info.outcome, main = innings.filter((i: any) => !i.super_over);
  if (main.length !== 2) continue;
  const m: RealMatch = {
    id: file.replace('.json', ''), title: `${side}’s T20 World Cup final ${info.dates[0].slice(0, 4)}`, date: info.dates[0], ground: [...new Set([info.venue.split(',')[0], info.city].filter(Boolean))].join(', '), best: info.player_of_match ?? [], overs: info.overs,
    official: o.by ? `${o.winner} won by ${Object.entries(o.by).map(([k, n]) => `${n} ${n === 1 ? k.replace(/s$/, '') : k}`)}` : 'Match tied',
    innings: main.map((i: any) => ({ team: i.team, bowling: info.teams.find((t: string) => t !== i.team), ...(i.target ? { target: i.target.runs } : {}), balls: i.overs.flatMap((v: any) => v.deliveries.map((d: any): RealBall => {
      const e = d.extras ?? {};
      return { over: v.over + 1, batter: d.batter, nonStriker: d.non_striker, bowler: d.bowler, bat: d.runs.batter, ...(e.wides && { wide: e.wides }), ...(e.noballs && { noball: e.noballs }), ...(e.byes && { bye: e.byes }), ...(e.legbyes && { legbye: e.legbyes }), ...(e.penalty && { penalty: e.penalty }), ...(d.runs.non_boundary && { ran: true }), ...(d.wickets && { outs: d.wickets.map((w: any) => ({ who: w.player_out, how: w.kind })) }) };
    })) })),
  };
  // Rain rules change the target and a tie can be settled later, so only plain results can be checked by adding up. Runs given before an innings starts are left out too.
  if (o.by && !o.method && !main.some((i: any) => i.penalty_runs)) {
    checked++; balls += m.innings.reduce((n, i) => n + i.balls.length, 0);
    if (winnerOf(m) === m.official) agree++; else wrong.push(`${m.id} ${m.date}: official "${m.official}", ours "${winnerOf(m)}"`);
  }
  if (info.event?.stage === 'Final' && CUP.test(info.event.name)) {
    writeFileSync(new URL(`${m.id}.json`, OUT), JSON.stringify(m));
    const [a, b] = m.innings.map((i) => addUp(i.balls));
    list.push({ id: m.id, title: m.title, date: m.date, teams: m.innings.map((i) => i.team), scores: [`${a.runs}/${a.wickets}`, `${b.runs}/${b.wickets}`], official: m.official });
  }
}
list.sort((a: any, b: any) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
writeFileSync(new URL('list.json', OUT), JSON.stringify(list, null, 1) + '\n');
console.log(`${list.length} finals saved. Our result agrees with the official one in ${agree} of ${checked} real matches (${balls.toLocaleString('en')} balls).`); wrong.slice(0, 40).forEach((w) => console.log('  ', w));
