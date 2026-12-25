'use client';
import { useMemo, useState } from 'react';
import type { Ball, InningsState, MatchState } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { isLegal, runRate, toOvers } from '../engine/rules.ts';
import { winHistory } from '../engine/insight.ts';
import { Flag } from './Brand.tsx';
import { ballName, plural } from '../lib/format.ts';

export function Scorecard({ state, balls }: { state: MatchState; balls: Ball[] }) {
  const [which, setWhich] = useState<number | null>(null);
  const i = Math.min(which ?? state.innings - 1, state.inns.length - 1), inn = state.inns[i];
  const mine = balls.filter((b) => b.cycle === state.cycle);
  const e = inn.extras;
  return (
    <div className="grid gap-3 pt-3">
      {state.inns.length > 1 && <div className="flex gap-2" role="group" aria-label="Innings">{state.inns.map((x, n) => <button key={n} className="chip" aria-pressed={n === i} onClick={() => setWhich(n)}>{TEAMS[x.team].name}</button>)}</div>}
      <h2>{TEAMS[inn.team].name} batting</h2>
      <div className="sheet" tabIndex={0} role="region" aria-label="Batting table">
        <table><thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col"><abbr title="Fours" className="no-underline">4s</abbr></th><th scope="col"><abbr title="Sixes" className="no-underline">6s</abbr></th><th scope="col"><abbr title="Strike rate" className="no-underline">SR</abbr></th></tr></thead>
          <tbody>{inn.batters.map((b, n) => <tr key={b.name}><th scope="row">{b.name}{!inn.closed && n === inn.striker ? '*' : ''}<span className="block text-sm font-medium text-muted">{b.out ?? 'not out'}</span></th><td><b>{b.runs}</b></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? ((b.runs / b.balls) * 100).toFixed(1) : '–'}</td></tr>)}</tbody></table>
      </div>
      <p className="text-[15px]">Extras <b>{e.wide + e.noball + e.bye + e.legbye}</b> <span className="text-muted">(wd {e.wide}, nb {e.noball}, b {e.bye}, lb {e.legbye})</span> · Total <b>{inn.runs}/{inn.wickets}</b> in {toOvers(inn.legal)}</p>
      {inn.fall.length > 0 && <p className="text-[15px] text-muted">Fall of wickets: {inn.fall.map((f) => `${f.runs}/${f.wicket} (${f.batter}, ${f.overs})`).join(', ')}</p>}
      <h2 className="mt-2">{TEAMS[inn.bowlingTeam].name} bowling</h2>
      <div className="sheet" tabIndex={0} role="region" aria-label="Bowling table">
        <table><thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col"><abbr title="Maidens" className="no-underline">M</abbr></th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead>
          <tbody>{inn.bowlers.filter((b) => b.legal + b.wides + b.noballs > 0).map((b) => <tr key={b.name}><th scope="row">{b.name}</th><td>{toOvers(b.legal)}</td><td>{b.maidens}</td><td>{b.runs}</td><td><b>{b.wickets}</b></td><td>{b.legal ? runRate(b.runs, b.legal).toFixed(2) : '–'}</td></tr>)}</tbody></table>
      </div>
      <Swing state={state} balls={mine} /><Manhattan state={state} /><Worm state={state} balls={mine} /><Wagon inn={inn} balls={mine.filter((b) => b.innings === i + 1)} />
      <Squads state={state} />
    </div>
  );
}

function Squads({ state }: { state: MatchState }) {
  const first = state.inns[0];
  return (
    <section className="card" aria-labelledby="squads-title"><h2 id="squads-title">Squads</h2>
      <div className="mt-2 grid grid-cols-2 gap-4 text-[15px]">{[first.team, first.bowlingTeam].map((c) => <div key={c} className="min-w-0"><h3 className="flex items-center gap-2 font-bold"><Flag code={TEAMS[c].flag} label="" />{TEAMS[c].name}</h3><ol className="mt-1">{TEAMS[c].squad.map((p) => <li key={p} className="break-words py-0.5">{p}</li>)}</ol></div>)}</div>
      <p className="mt-2 text-sm text-muted">Invented players. Any likeness to a real person is accidental.</p>
    </section>
  );
}

const W = 340, H = 170, L = 26, B = 22;
const colour = (i: number) => `var(--series-${i + 1})`;
function Legend({ state }: { state: MatchState }) {
  return <p className="mb-1 flex gap-4 text-sm">{state.inns.map((x, i) => <span key={i} className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: colour(i) }} />{TEAMS[x.team].name}</span>)}</p>;
}
function Axis({ max, step, overs, x }: { max: number; step: number; overs: number; x: (o: number) => number }) {
  return <g fill="var(--muted)" fontSize="13">{Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).map((v) => { const y = H - B - (v / max) * (H - B - 10); return <g key={v}><line x1={L} x2={W} y1={y} y2={y} stroke="var(--border)" /><text x={L - 5} y={y + 4} textAnchor="end">{v}</text></g>; })}
    {Array.from({ length: overs }, (_, i) => <text key={i} x={x(i + 1)} y={H - 6} textAnchor="middle">{i + 1}</text>)}</g>;
}

/** Runs in each over. A dot above the bar is a wicket. */
function Manhattan({ state }: { state: MatchState }) {
  const [tip, setTip] = useState('');
  const most = Math.max(12, ...state.inns.flatMap((i) => i.overs.map((o) => o.runs))), step = most > 24 ? 10 : 5, max = Math.ceil(most / step) * step;
  const slot = (W - L) / state.maxOvers, x = (o: number) => L + slot * (o - 0.5), w = Math.min(11, slot / 2 - 2);
  return (
    <figure className="card"><figcaption className="mb-1 text-lg font-extrabold">Runs in each over</figcaption><Legend state={state} />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={state.inns.map((n) => `${TEAMS[n.team].name}: ${n.overs.map((o) => o.runs).join(', ')}`).join('. ')} onPointerLeave={() => setTip('')}>
        <Axis max={max} step={step} overs={state.maxOvers} x={x} />
        {state.inns.map((n, i) => n.overs.map((o, k) => {
          const h = (o.runs / max) * (H - B - 10), left = x(k + 1) + (i ? 1 : -w - 1), y = H - B - h, r = Math.min(3, h);
          return <g key={`${i}-${k}`} onPointerEnter={() => setTip(`${TEAMS[n.team].name}, over ${k + 1}: ${plural(o.runs, 'run')}, ${plural(o.wickets, 'wicket')}`)}>
            <rect x={left - 1} y={6} width={w + 2} height={H - B - 6} fill="transparent" />
            <path d={`M${left} ${H - B}V${y + r}q0 ${-r} ${r} ${-r}H${left + w - r}q${r} 0 ${r} ${r}V${H - B}z`} fill={colour(i)} />
            {Array.from({ length: o.wickets }, (_, z) => <circle key={z} cx={left + w / 2} cy={y - 6 - z * 8} r="3" fill="var(--wicket)" stroke="var(--surface)" />)}
          </g>;
        }))}
      </svg>
      <p className="min-h-6 text-sm" aria-live="off">{tip || <span className="text-muted">Red dots are wickets. Touch a bar for details.</span>}</p>
    </figure>
  );
}

/** The race: total runs after every legal ball. */
function Worm({ state, balls }: { state: MatchState; balls: Ball[] }) {
  const [at, setAt] = useState<number | null>(null);
  const lines = state.inns.map((_, i) => [0, ...balls.filter((b) => b.innings === i + 1).reduce<number[]>((a, b) => { if (isLegal(b)) a.push(b.score.runs); else if (a.length) a[a.length - 1] = b.score.runs; return a; }, [])]);
  const most = Math.max(40, ...lines.flat()), step = most > 120 ? 50 : 20, max = Math.ceil(most / step) * step;
  const x = (ball: number) => L + (ball / (state.maxOvers * 6)) * (W - L - 34), y = (r: number) => H - B - (r / max) * (H - B - 10);
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(state.maxOvers * 6, Math.round((((e.clientX - b.left) / b.width) * W - L) / (W - L - 34) * state.maxOvers * 6)))); };
  return (
    <figure className="card"><figcaption className="mb-1 text-lg font-extrabold">The race</figcaption><Legend state={state} />
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={`Total runs over time. ${state.inns.map((n) => `${TEAMS[n.team].name} ${n.runs} after ${toOvers(n.legal)} overs`).join('. ')}`} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        <Axis max={max} step={step} overs={state.maxOvers} x={(o) => x(o * 6)} />
        {at !== null && <line x1={x(at)} x2={x(at)} y1={8} y2={H - B} stroke="var(--control)" />}
        {lines.map((l, i) => <g key={i}><polyline points={l.map((r, b) => `${x(b)},${y(r)}`).join(' ')} fill="none" stroke={colour(i)} strokeWidth="2" strokeLinejoin="round" /><circle cx={x(l.length - 1)} cy={y(l.at(-1)!)} r="4" fill={colour(i)} stroke="var(--surface)" strokeWidth="2" />{at !== null && l[at] !== undefined && <circle cx={x(at)} cy={y(l[at])} r="4" fill={colour(i)} stroke="var(--surface)" strokeWidth="2" />}</g>)}
      </svg>
      <p className="min-h-6 text-sm">{at === null ? <span className="text-muted">Move across the chart to compare any moment.</span> : `After ${toOvers(at)} overs: ${lines.map((l, i) => `${TEAMS[state.inns[i].team].code} ${l[at] ?? '–'}`).join(', ')}`}</p>
    </figure>
  );
}

/** How the win chance moved. Above the middle line the side that batted first is favourite, below it the other side is. */
function Swing({ state, balls }: { state: MatchState; balls: Ball[] }) {
  const [at, setAt] = useState<number | null>(null);
  const story = useMemo(() => winHistory(state, balls), [state, balls]);
  if (!story) return null;
  const a = TEAMS[state.inns[0].team], b = TEAMS[state.inns[0].bowlingTeam], all = state.maxOvers * 12, top = 10, foot = H - B, mid = (top + foot) / 2;
  const x = (n: number) => L + 12 + (n / all) * (W - L - 24), y = (c: number) => foot - (c / 100) * (foot - top);
  const { line, swing } = story, last = line.at(-1)!, seen = at === null ? null : [...line].reverse().find((m) => m.ball <= at) ?? line[0];
  const path = line.map((m) => `${x(m.ball)},${y(m.chance)}`).join(' '), area = `${x(0)},${mid} ${path} ${x(last.ball)},${mid}`;
  const big = swing && balls.find((n) => n.seq === swing.seq), spot = swing && line[balls.findIndex((n) => n.seq === swing.seq) + 1];
  const when = (n: number) => (n <= all / 2 ? `${toOvers(n)} overs` : `${toOvers(n - all / 2)} overs of the chase`);
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last.ball, Math.round((((e.clientX - r.left) / r.width) * W - L - 12) / (W - L - 24) * all)))); };
  return (
    <figure className="card"><figcaption className="mb-1 text-lg font-extrabold">How the match swung</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={`Win chance over time, an estimate. Now ${a.name} ${last.chance}%, ${b.name} ${100 - last.chance}%.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        <clipPath id="ahead"><rect x="0" y="0" width={W} height={mid} /></clipPath><clipPath id="behind"><rect x="0" y={mid} width={W} height={H} /></clipPath>
        <polygon points={area} fill={colour(0)} opacity=".3" clipPath="url(#ahead)" /><polygon points={area} fill={colour(1)} opacity=".3" clipPath="url(#behind)" />
        <line x1={x(0)} x2={x(all)} y1={mid} y2={mid} stroke="var(--control)" /><line x1={x(all / 2)} x2={x(all / 2)} y1={top} y2={foot} stroke="var(--border)" />
        <g fill="var(--text)" fontSize="13" fontWeight="700"><text x="0" y={top + 12}>{a.code}</text><text x="0" y={foot - 2}>{b.code}</text></g>
        <g fill="var(--muted)" fontSize="13" textAnchor="middle"><text x="14" y={mid + 4}>50%</text><text x={x(all / 4)} y={H - 5}>1st innings</text><text x={x(all * 0.75)} y={H - 5}>Chase</text></g>
        <polyline points={path} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />
        {seen && <line x1={x(seen.ball)} x2={x(seen.ball)} y1={top} y2={foot} stroke="var(--control)" />}
        {spot && <circle cx={x(spot.ball)} cy={y(spot.chance)} r="4.5" fill="var(--six)" stroke="var(--surface)" strokeWidth="2" />}
        <circle cx={x((seen ?? last).ball)} cy={y((seen ?? last).chance)} r="4.5" fill="var(--text)" stroke="var(--surface)" strokeWidth="2" />
      </svg>
      <p className="min-h-20 text-sm">{seen ? `After ${when(seen.ball)}: ${a.code} ${seen.chance}%, ${b.code} ${100 - seen.chance}%` : swing && big ? <><b>Biggest swing:</b> {state.inns.length > 1 ? `innings ${big.innings}, ` : ''}ball {ballName(big)}, {big.isWicket ? `${big.batter} out` : plural(big.totalRuns, 'run')}. {Math.abs(swing.by)} points to {swing.by > 0 ? a.name : b.name}. <span className="text-muted">Amber dot. An estimate, from a formula fitted to 5,000 simulated matches, not a guess by AI.</span></> : <span className="text-muted">An estimate, worked out after every ball.</span>}</p>
    </figure>
  );
}

/** Where the runs went, from the angle and distance stored with each ball. */
function Wagon({ inn, balls }: { inn: InningsState; balls: Ball[] }) {
  const [who, setWho] = useState('');
  const shots = balls.filter((b) => b.angle !== null && b.runs > 0 && (!who || b.batter === who));
  const end = (b: Ball) => { const q = (b.angle! * Math.PI) / 180, dx = Math.sin(q), dy = -Math.cos(q), k = 20 * dy, rope = -k + Math.sqrt(k * k - 400 + 128 * 128); return `${(150 + dx * rope * Math.min(1.1, b.distance!)).toFixed(0)} ${(170 + dy * rope * Math.min(1.1, b.distance!)).toFixed(0)}`; };
  const zones = Object.entries(shots.reduce<Record<string, number>>((a, b) => ({ ...a, [b.zone!]: (a[b.zone!] ?? 0) + b.runs }), {})).sort((a, b) => b[1] - a[1]);
  return (
    <figure className="card"><figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2 text-lg font-extrabold">Where the runs went
      <select className="field !h-11 !w-auto text-[15px]" aria-label="Choose a batter" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{inn.batters.map((b) => <option key={b.name}>{b.name}</option>)}</select></figcaption>
      <svg viewBox="0 0 300 300" className="mx-auto block w-full max-w-[330px]" role="img" aria-label="Ground seen from above with a line for each scoring shot">
        <circle cx="150" cy="150" r="140" fill="none" stroke="var(--a)" strokeWidth="7" strokeDasharray="14 5" /><circle cx="150" cy="150" r="128" fill="var(--turf)" stroke="var(--text)" strokeWidth="2" />
        <ellipse cx="150" cy="150" rx="62" ry="72" fill="none" stroke="var(--text)" opacity=".5" strokeDasharray="4 5" /><rect x="143" y="122" width="14" height="56" rx="2" fill="#a98f5c" />
        {shots.map((b) => <path key={b.seq} d={`M150 170L${end(b)}`} stroke={`var(--${b.runs === 6 ? 'six' : b.runs === 4 ? 'four' : 'text'})`} strokeWidth={b.runs >= 4 ? 3 : 1.3} strokeLinecap="round" />)}
      </svg>
      <p className="mt-2 text-sm">{zones.length ? <>Most runs: {zones.slice(0, 3).map(([z, r]) => `${z} ${r}`).join(', ')}. <span className="text-muted">Amber sixes, green fours. Every batter is shown right-handed.</span></> : <span className="text-muted">No scoring shots yet.</span>}</p>
    </figure>
  );
}
