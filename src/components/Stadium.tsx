'use client';
// The ground from above. Every line is a stored ball: its angle, distance and place come from the server, nothing is made up here.
import { memo, useEffect, useState } from 'react';
import { ALL_SEATS, BATTER_Y, landing, type Seat, seatId, seatPlace, standAt, STANDS } from '../shared/seats.ts';
import type { Ball, MatchState } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { ballName, plural } from '../lib/format.ts';
import type { View } from '../lib/feed.ts';
import { currentInnings } from '../engine/rules.ts';

const CX = 195, CY = 122, RX = 128, RY = 80, BAT_Y = BATTER_Y * RY;
const r1 = (n: number) => Math.round(n * 10) / 10;

const at = ([x, y]: [number, number]): [number, number] => [r1(CX + x * RX), r1(CY + y * RY)];

const Stands = memo(function Stands({ a, b, stripes, taken, mine }: { a: string; b: string; stripes: readonly string[]; taken: Seat[]; mine: string }) {
  const booked = new Set(taken.map((t) => t.seat));
  return <g>
    {ALL_SEATS.map((s, i) => { const id = seatId(s), [x, y] = at(seatPlace(s)); return <circle key={id} cx={x} cy={y} r={id === mine ? 5.5 : booked.has(id) ? 3.6 : 2.7} fill={id === mine ? 'var(--six)' : [a, b, stripes[i % 3], a][(i * 5 + s.row * 3) % 4]} stroke="var(--text)" strokeWidth={id === mine ? 2 : booked.has(id) ? 1.6 : 0.5} />; })}
    {STANDS.map((name, i) => { const q = ((i + 0.5) / STANDS.length) * Math.PI * 2; return <text key={name} x={r1(CX + Math.cos(q) * RX * 0.9)} y={r1(CY + Math.sin(q) * RY * 0.88 + 3.5)} textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--text)" opacity=".7">{name}</text>; })}
  </g>;
});

/** A wave along each roaring stand, seat by seat. */
function Roar({ stands }: { stands: string[] }) {
  return <g aria-hidden>{ALL_SEATS.filter((s) => stands.includes(STANDS[s.stand])).map((s) => { const [x, y] = at(seatPlace(s)); return <circle key={seatId(s)} className="roar" cx={x} cy={y} r="4.6" fill="var(--six)" stroke="var(--text)" strokeWidth="1" style={{ animationDelay: `${s.num * 0.09 + s.row * 0.04}s` }} />; })}</g>;
}

export function Stadium({ roar, state, balls, missed, seats, mySeat, onStand }: { roar: View['roar']; state: MatchState; balls: Ball[]; missed: number; seats: Seat[]; mySeat: string; onStand: (stand: string) => void }) {
  // Tapping the seats opens that stand. The same choice is a normal button list in "My seat", for keyboards and screen readers.
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (((e.clientX - r.left) / r.width) * 390 - CX) / RX, y = (((e.clientY - r.top) / r.height) * 244 - CY) / RY;
    if (Math.hypot(x, y) > 1.04) onStand(standAt(x, y));
  };
  const [loud, setLoud] = useState<View['roar']>(null);
  useEffect(() => { if (!roar) return; setLoud(roar); const t = setTimeout(() => setLoud(null), 9000); return () => clearTimeout(t); }, [roar]);
  const inn = currentInnings(state), bat = TEAMS[inn.team], bowl = TEAMS[inn.bowlingTeam];
  const [show, setShow] = useState<'over' | 'boundaries' | 'all' | 'away'>('over'), [away, setAway] = useState<number[]>([]);
  // Remember which balls arrived while the fan was disconnected, so they can be seen after the banner goes.
  useEffect(() => { if (missed > 0) { setAway(balls.slice(-missed).map((b) => b.seq)); setShow('away'); } }, [missed]);
  const mine = balls.filter((b) => b.cycle === state.cycle && b.innings === state.innings), last = mine.at(-1);
  const drawn = (show === 'away' ? balls.filter((b) => away.includes(b.seq)) : mine.filter((b) => (show === 'over' ? b.over === last?.over : show === 'boundaries' ? b.runs === 4 || b.runs === 6 : b.runs > 0))).filter((b) => b.angle !== null);
  const views = [['over', 'This over'], ['boundaries', 'Boundaries'], ['all', 'All runs'], ...(away.length ? [['away', 'What I missed']] : [])] as [typeof show, string][];
  const colour = (b: Ball) => (b.isWicket ? 'var(--wicket)' : b.runs === 6 ? 'var(--six)' : b.runs === 4 ? 'var(--four)' : 'var(--text)');
  return (
    <section aria-label="Stadium view">
      <svg viewBox="0 0 390 244" className="block w-full cursor-pointer" onClick={pick} role="img" aria-label={`The stadium from above. ${plural(drawn.length, 'ball')} drawn: ${drawn.slice(-8).map((b) => `${ballName(b)} ${b.isWicket ? 'wicket' : plural(b.runs, 'run')} ${b.zone}`).join(', ')}`}>
        <ellipse cx={CX} cy={CY} rx={RX * 1.46} ry={RY * 1.46} fill="var(--raised)" stroke="var(--text)" strokeWidth="2" />
        <Stands a={bat.accent} b={bowl.accent} stripes={bat.stripes} taken={seats} mine={mySeat} />
        {loud && <Roar key={loud.over} stands={loud.stands.map((s) => s.stand)} />}
        <clipPath id="turf"><ellipse cx={CX} cy={CY} rx={RX} ry={RY} /></clipPath>
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="var(--turf)" />
        <g clipPath="url(#turf)" fill="var(--text)" opacity=".05">{[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={CX - RX + i * 40} y="30" width="20" height="190" />)}</g>
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="none" stroke="var(--surface)" strokeWidth="3" /><ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="none" stroke="var(--text)" strokeWidth="1" />
        <ellipse cx={CX} cy={CY} rx={RX * 0.52} ry={RY * 0.58} fill="none" stroke="var(--text)" opacity=".4" strokeDasharray="3 5" />
        <rect x={CX - 6} y={CY - 24} width="12" height="50" rx="2" fill="#c9a866" stroke="var(--text)" strokeWidth=".8" />
        {[CY - 19, CY + BAT_Y].map((y) => <path key={y} d={`M${CX - 3} ${y}h6`} stroke="var(--text)" strokeWidth="2" />)}
        {drawn.map((b) => { const [x, y] = at(landing(b)!), newest = b.seq === last?.seq; return <g key={b.seq}><path className={newest ? 'shot' : ''} pathLength="1" d={`M${CX} ${CY + BAT_Y}L${x} ${y}`} stroke={colour(b)} strokeWidth={newest ? 3.4 : b.runs >= 4 ? 2.4 : 1.4} strokeLinecap="round" />{(show === 'over' || show === 'away' || b.runs >= 4) && <><circle cx={x} cy={y} r="8.5" fill={colour(b)} stroke="var(--surface)" strokeWidth="1.5" /><text x={x} y={y + 4.2} textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--bg)">{b.isWicket ? 'W' : b.runs}</text></>}</g>; })}
      </svg>
      <div className="scroller !mx-0 px-3.5 pt-1" role="group" aria-label="Which balls to draw">{views.map(([v, l]) => <button key={v} className="chip" aria-pressed={show === v} onClick={() => setShow(v)}>{l}</button>)}</div>
      <p role="status" className="px-3.5 text-[15px] font-bold">{loud && <span className="block pt-2">{loud.stands.length > 1 ? 'Stands' : 'Stand'} {loud.stands.map((s) => s.stand).join(', ').replace(/, (\w)$/, ' and $1')} {loud.stands.length > 1 ? 'roar' : 'roars'}! {loud.stands[0].fans}{loud.stands.length > 1 ? ' or more' : ''} there called over {loud.over} exactly.</span>}</p>
      <p className="px-3.5 pt-2 text-sm">{last && show === 'over' ? <><b>Last ball:</b> {last.zone ? `${last.isWicket ? last.wicketType : plural(last.runs, 'run')}, ${last.zone}` : last.isWicket ? last.wicketType : last.extraType === 'noball' ? 'no-ball' : last.extraType === 'legbye' ? 'leg bye' : last.extraType ?? 'dot'}.</> : drawn.length ? `${plural(drawn.length, 'ball')} on the map.` : 'Nothing to draw yet.'} <span className="text-muted">Tap a stand to sit there. Simulated ground.</span></p>
    </section>
  );
}
