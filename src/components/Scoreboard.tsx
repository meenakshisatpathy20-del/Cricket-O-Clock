import type { Ball, MatchState } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { currentInnings, isLegal, runRate, toOvers } from '../engine/rules.ts';
import { matchPulse, projected, winChance } from '../engine/insight.ts';
import { ballName, kind, mark, plural } from '../lib/format.ts';
import { Flag } from './Brand.tsx';

/** Our signature: six marks around a cricket ball, one for each legal ball of the over. */
function OverClock({ balls, stopped }: { balls: Ball[]; stopped: boolean }) {
  const last = balls.at(-1);
  const over = last ? balls.filter((b) => b.cycle === last.cycle && b.innings === last.innings && b.over === last.over && isLegal(b)) : [];
  const turn = (Math.max(0, over.length) * 60) - 30;
  return (
    <svg viewBox="-1 -1 82 82" className={`clock ${stopped ? 'stopped' : ''}`} role="img" aria-label={`Over clock: ${over.length} of 6 legal balls bowled`}>
      {Array.from({ length: 6 }, (_, i) => {
        const a = ((i * 60 + 30 - 90) * Math.PI) / 180, x = Math.round((40 + 31 * Math.cos(a)) * 10) / 10, y = Math.round((40 + 31 * Math.sin(a)) * 10) / 10, b = over[i];
        return <g key={i}><circle cx={x} cy={y} r="8.5" className={`slot ${b ? `on ${kind(b)}` : ''}`} />{b && <text x={x} y={y + 4.2} className={kind(b)}>{b.extraType ? b.extras : mark(b)}</text>}</g>;
      })}
      <g className="face"><circle cx="40" cy="40" r="20" fill="#b91c33" stroke="var(--text)" strokeWidth="2" /><path d="M29 24q9 16 0 32M51 24q-9 16 0 32" stroke="#fff" strokeWidth="1.6" strokeDasharray="2.5 2.5" fill="none" /></g>
      <g className="hand" style={{ transform: `rotate(${turn}deg)` }}><path d="M40 42V29" stroke="var(--text)" strokeWidth="3" strokeLinecap="round" /><path d="M40 30V19" stroke="#e5b567" strokeWidth="6" strokeLinecap="round" /></g>
      <circle cx="40" cy="40" r="3" fill="var(--text)" />
    </svg>
  );
}

const Plates = ({ text }: { text: string }) => <>{[...text].map((c, i) => <span key={`${text.length - i}${c}`} className="plate">{c}</span>)}</>;

export function Scoreboard({ state, balls, stopped }: { state: MatchState; balls: Ball[]; stopped: boolean }) {
  const inn = currentInnings(state), left = state.maxOvers * 6 - inn.legal, need = state.target !== null ? state.target - inn.runs : null;
  const bat = TEAMS[inn.team], bowl = TEAMS[inn.bowlingTeam], first = state.inns[0];
  return (
    <div className="wrap">
      <div className="flex items-center justify-between px-3.5 pb-1.5 pt-2">
        <div className="min-w-0">
          <h1 className="flex items-center gap-[7px] text-sm font-bold"><Flag code={bat.flag} label={bat.name} />{bat.code}<span className="text-muted">v</span><Flag code={bowl.flag} label={bowl.name} /><span className="text-muted">{bowl.code}{state.innings === 2 && ` ${first.runs}/${first.wickets}`}</span></h1>
          <p className="mb-1.5 mt-1 flex items-baseline gap-2.5"><span className="sr-only">{bat.name} {inn.runs} for {inn.wickets}, </span><strong aria-hidden="true" className="text-[38px] font-extrabold leading-[1.1] tracking-tight" data-testid="score" aria-label={`${inn.runs} for ${inn.wickets}`}><Plates text={String(inn.runs)} />/<Plates text={String(inn.wickets)} /></strong><span className="text-[17px] font-bold">{toOvers(inn.legal)} ov</span></p>
          <p className="flex flex-wrap gap-x-3 text-sm">
            {state.result ? <b>{state.result.text}</b> : need !== null ? <span>{bat.code} need <b>{Math.max(0, need)}</b> off <b>{left}</b></span> : <span>{inn.closed ? 'Innings break' : `${bat.code} batting`}</span>}
            <span className="text-muted">CRR {runRate(inn.runs, inn.legal).toFixed(2)}</span>
            {need !== null && !state.result && left > 0 && <span className="text-muted">RRR {runRate(need, left).toFixed(2)}</span>}
          </p>
        </div>
        <OverClock balls={balls} stopped={stopped} />
      </div>
    </div>
  );
}

/** The last balls, under the pinned score. They scroll away with the page, so a small phone keeps more room for reading. */
export const LastBalls = ({ balls }: { balls: Ball[] }) => (
  <div className="paint border-b border-line"><div className="wrap min-[700px]:flex min-[700px]:items-center min-[700px]:justify-between">
      <p className="whitespace-nowrap px-3.5 pb-1 text-xs min-[700px]:pb-2 min-[700px]:text-sm"><b>Simulated match.</b> Players and balls are generated.</p>
      <ol className="flex h-[34px] justify-end [@media(max-height:600px)]:hidden gap-[5px] overflow-hidden px-3.5 pb-2" aria-label="Latest balls, oldest first">
        {balls.slice(-12).map((b, i, all) => <li key={b.seq} className={`ball ${kind(b)} ${i < all.length - 10 ? 'max-[479px]:hidden' : ''}`} aria-label={`${ballName(b)}: ${b.isWicket ? 'wicket' : plural(b.totalRuns, 'run')}${b.extraType ? `, ${b.extraType}` : ''}`}>{mark(b)}</li>)}
      </ol>
  </div></div>
);

export function Pulse({ state, last }: { state: MatchState; last?: Ball }) {
  const inn = currentInnings(state), bat = TEAMS[inn.team], bowl = TEAMS[inn.bowlingTeam], p = winChance(state), end = projected(state), beat = matchPulse(state, last?.runs, last?.isWicket);
  const st = inn.batters[inn.striker], ns = inn.batters[inn.nonStriker], bowler = inn.bowlers[Math.floor(inn.legal / 6) % inn.bowlers.length];
  return (
    <section aria-label="Match situation" className="px-3.5 pt-3">
      <p className="mb-2 flex items-center gap-[7px] text-[15px]" title="Worked out from the match situation. Not a real heart rate.">
        <svg viewBox="0 0 24 24" className="heart size-[22px]" aria-hidden="true"><path d="M12 20C3 14 3 5 8 5q3 0 4 3 1-3 4-3c5 0 5 9-4 15z" /></svg>
        <span className="whitespace-nowrap">Match pulse</span> <b className="text-lg font-extrabold">{beat}</b><span className="hidden truncate min-[360px]:inline">{beat < 84 ? 'Settle in' : beat < 106 ? 'It’s building' : 'Racing!'}</span>
        <svg viewBox="0 0 120 24" className="ml-auto h-6 w-24 flex-none" aria-hidden="true"><path className="trace" pathLength="100" d="M0 13h18l4-4 4 4h6l4-11 6 20 5-9h20l4-4 4 4h6l4-11 6 20 5-9h20" /></svg>
      </p>
      <div className="h-2.5 overflow-hidden rounded-full ring-1 ring-control" style={{ background: 'var(--b)' }}><div className="h-full border-r-[3px] border-bg transition-[width] duration-500" style={{ width: `${p}%`, background: 'var(--a)' }} /></div>
      <p className="mt-1 flex justify-between text-[13px] font-bold"><span>{bat.code} {p}%</span><span className="font-medium text-muted">Win chance in this simulation</span><span>{100 - p}% {bowl.code}</span></p>
      {end && <p className="mt-2 text-[15px]">Heading for about <b>{end.runs}/{end.wickets}</b> <span className="text-muted">(estimate)</span></p>}
      {!inn.closed && <p className="mt-2 flex flex-wrap gap-x-4 text-[15px]"><span><b>{st.name}*</b> {st.runs} <span className="text-muted">({st.balls})</span></span><span>{ns.name} {ns.runs} <span className="text-muted">({ns.balls})</span></span><span className="text-muted">{bowler.name} {bowler.wickets}/{bowler.runs}</span><span className="text-muted">Stand {inn.partnership.runs} ({inn.partnership.balls})</span></p>}
      {state.freeHit && !state.result && <p className="mt-2 font-bold text-six">Free hit coming up!</p>}
    </section>
  );
}
