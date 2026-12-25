'use client';
// Real World Cup finals, replayed one ball at a time. Nothing here is live, simulated or written by AI.
import { Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { addUp, isLegalBall, lineFor, totalOf, wicketsIn, winnerOf, type RealBall, type RealMatch } from '../engine/real.ts';
import { runRate, toOvers } from '../engine/rules.ts';
import { api } from '../lib/api.ts';
import { plural } from '../lib/format.ts';
import { Brand } from './Brand.tsx';

interface Listed { id: string; title: string; date: string; teams: string[]; scores: string[]; official: string }
const START = '1415755', SPEEDS = [['1 ball a second', 1000], ['Fast', 200]] as const;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const look = (b: RealBall) => (wicketsIn(b) ? 'wicket' : b.bat === 6 && !b.ran ? 'six' : b.bat === 4 && !b.ran ? 'four' : isLegalBall(b) ? '' : 'extra');
const face = (b: RealBall) => (wicketsIn(b) ? 'W' : b.wide ? 'wd' : b.noball ? 'nb' : String(totalOf(b) || '•'));

export function Finals() {
  const [list, setList] = useState<Listed[]>([]), [id, setId] = useState(START), [m, setM] = useState<RealMatch | null>(null), [error, setError] = useState('');
  const [at, setAt] = useState(0), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState<number>(1000);
  useEffect(() => { api<Listed[]>('/finals/list.json').then(setList, (e) => setError(e.message)); }, []);
  useEffect(() => { let on = true; setM(null); setAt(0); setPlaying(false); setError(''); api<RealMatch>(`/finals/${id}.json`).then((x) => { if (on) setM(x); }, (e) => { if (on) setError(e.message); }); return () => { on = false; }; }, [id]);
  const first = m?.innings[0].balls.length ?? 0, all = first + (m?.innings[1].balls.length ?? 0), done = Boolean(m) && at >= all;
  useEffect(() => { if (!playing || !m) return; if (at >= all) { setPlaying(false); return; } const t = setTimeout(() => setAt((n) => n + 1), speed); return () => clearTimeout(t); }, [playing, at, all, speed, m]);
  const now = useMemo(() => {
    if (!m) return null;
    const second = at > first, inn = m.innings[second ? 1 : 0], balls = inn.balls.slice(0, second ? at - first : at);
    return { second, inn, balls, card: addUp(balls), before: addUp(m.innings[0].balls), last: balls.at(-1) };
  }, [m, at, first]);

  const pick = <div className="scroller !mx-0 pb-1" role="group" aria-label="Choose a final" tabIndex={0}>{list.map((x) => <button key={x.id} aria-pressed={x.id === id} onClick={() => setId(x.id)} className={`flex min-h-14 flex-none flex-col justify-center rounded-[10px] border bg-surface px-3 text-left text-sm ${x.id === id ? 'border-ink' : 'border-line'}`}><b>{x.title.replace(' T20 World Cup final', '')}</b><span className="text-xs text-muted">{x.teams.join(' v ')}</span></button>)}</div>;
  const target = m ? now!.before.runs + 1 : 0, left = m ? m.overs * 6 - (now?.card.legal ?? 0) : 0, big = 'text-[38px] font-extrabold leading-[1.1] tracking-tight';
  const top = Math.max(16, ...(m?.innings.flatMap((i) => addUp(i.balls).overs) ?? []));
  return (
    <main className="wrap grid grid-cols-[minmax(0,1fr)] gap-4 p-3.5 pb-16">
      <div className="flex items-center py-1"><Brand /></div>
      <div><h1 className="font-hand text-[34px] leading-tight">Real finals, ball by ball</h1><p className="mt-1 max-w-prose text-muted"><b>Real matches, already played.</b> This is a replay, not live. Every ball is as it was bowled, and our code adds up the score from them.</p></div>
      {pick}
      {error && <p role="alert" className="font-bold text-danger">{error}</p>}
      {!m && !error && <div className="bone h-72" />}
      {m && now && <>
        <section className="card" aria-label="Score">
          <p className="text-sm text-muted">{m.title}. {m.ground}, {day(m.date)}</p>
          <p className="mt-2 font-bold">{now.inn.team} batting{now.second && <span className="font-medium text-muted">, {m.innings[0].team} made {now.before.runs}/{now.before.wickets}</span>}</p>
          <p className="flex items-baseline gap-2.5"><strong className={big} data-testid="real-score">{now.card.runs}/{now.card.wickets}</strong><span className="text-[17px] font-bold">{toOvers(now.card.legal)} ov</span></p>
          <p className="text-[15px]">{done ? <b>{winnerOf(m)}</b> : now.second ? <>{now.inn.team} need <b>{Math.max(0, target - now.card.runs)}</b> off <b>{left}</b></> : <>Run rate {runRate(now.card.runs, now.card.legal).toFixed(2)}</>}</p>
          {done && <p className="mt-1 text-[15px] text-muted">Official result: {m.official}. {winnerOf(m) === m.official ? 'Our count agrees.' : 'Our count is different.'} Player of the match: {m.best.join(', ') || 'not recorded'}.</p>}
          <ol className="mt-3 flex min-h-[30px] gap-[5px] overflow-hidden" aria-label="Latest balls, oldest first">{now.balls.slice(-10).map((b, i) => <li key={`${at}-${i}`} className={`ball ${look(b)}`}>{face(b)}</li>)}</ol>
          <p className="mt-2 min-h-12 text-[15px]" aria-live={speed === 1000 ? 'polite' : 'off'}>{now.last ? lineFor(now.last) : 'Press play for the first ball.'}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="btn" onClick={() => { if (done) setAt(0); setPlaying(!playing); }}>{playing ? <><Pause size={18} aria-hidden /> Pause</> : <><Play size={18} aria-hidden /> {done ? 'Play again' : 'Play'}</>}</button>
            {SPEEDS.map(([name, ms]) => <button key={name} className="chip" aria-pressed={speed === ms} onClick={() => setSpeed(ms)}>{name}</button>)}
            <button className="chip" onClick={() => { const chase = m.innings[1].balls, lastOver = chase.at(-1)!.over; setAt(first + chase.findIndex((b) => b.over === lastOver)); setPlaying(true); setSpeed(1000); }}>The last over</button>
          </div>
          <label className="mt-3 block text-sm text-muted">Move to any ball<input type="range" min={0} max={all} value={at} onChange={(e) => { setPlaying(false); setAt(Number(e.target.value)); }} className="mt-1 h-11 w-full accent-four" aria-valuetext={`${now.inn.team} ${now.card.runs} for ${now.card.wickets} after ${toOvers(now.card.legal)} overs`} /></label>
        </section>
        <div className="grid items-start gap-4 min-[900px]:grid-cols-2">
          <section className="card overflow-x-auto"><h2>{now.inn.team} batting</h2><table className="mt-2 w-full text-[15px]"><thead><tr className="text-right text-sm text-muted"><th className="text-left font-medium">Batter</th><th className="font-medium">R</th><th className="font-medium">B</th><th className="font-medium">4s</th><th className="font-medium">6s</th></tr></thead><tbody>
            {now.card.batters.map((b) => <tr key={b.name} className="border-t border-line text-right"><th scope="row" className="py-1.5 text-left font-bold">{b.name}<span className="block text-xs font-medium text-muted">{b.out ?? 'not out'}</span></th><td className="font-extrabold">{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td></tr>)}</tbody></table>{!now.card.batters.length && <p className="mt-2 text-muted">Nobody has batted yet.</p>}</section>
          <section className="card overflow-x-auto"><h2>{now.inn.bowling} bowling</h2><table className="mt-2 w-full text-[15px]"><thead><tr className="text-right text-sm text-muted"><th className="text-left font-medium">Bowler</th><th className="font-medium">O</th><th className="font-medium">R</th><th className="font-medium">W</th></tr></thead><tbody>
            {now.card.bowlers.map((b) => <tr key={b.name} className="border-t border-line text-right"><th scope="row" className="py-1.5 text-left font-bold">{b.name}</th><td>{toOvers(b.legal)}</td><td>{b.runs}</td><td className="font-extrabold">{b.wickets}</td></tr>)}</tbody></table>
            <h2 className="mt-5">Runs in each over</h2>
            <ol className="mt-2 flex h-28 items-end gap-[2px]" aria-label={`Runs in each over, ${now.inn.team}`}>{Array.from({ length: m.overs }, (_, i) => { const r = now.card.overs[i]; return <li key={i} className="flex h-full flex-1 flex-col justify-end text-center text-xs" aria-label={r === undefined ? `Over ${i + 1}: not bowled` : `Over ${i + 1}: ${plural(r, 'run')}`}><span aria-hidden className="max-[420px]:hidden">{r}</span><span className="block rounded-t bg-four" style={{ height: `${((r ?? 0) / top) * 76}%` }} /></li>; })}</ol></section>
        </div>
      </>}
      <p className="max-w-prose text-sm text-muted">Ball-by-ball data from <a className="underline" href="https://cricsheet.org">Cricsheet</a>, used under the <a className="underline" href="https://opendatacommons.org/licenses/by/1-0/">Open Data Commons Attribution License</a>. We are not connected with the ICC, any team or any player. The live match on the front page is separate, and simulated.</p>
    </main>
  );
}
