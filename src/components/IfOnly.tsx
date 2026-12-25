'use client';
import { useEffect, useState } from 'react';
import { Share2 } from 'lucide-react';
import { track } from './Analytics.tsx';
import { before, change, playOn, type Futures as Tally } from '../engine/ifonly.ts';
import { currentInnings } from '../engine/rules.ts';
import type { Outcome } from '../engine/simulator.ts';
import type { Ball, MatchState } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { ballName, plural } from '../lib/format.ts';
import { BackToLive } from './BackToLive.tsx';
import { Dialog } from './Dialogs.tsx';

const FUTURES = 1000, SLICE = 50;
const CHOICES: [Outcome, string, (b: Ball) => boolean][] = [
  ['6', 'It went for six', (b) => b.runs === 6 && !b.extraType], ['4', 'It went for four', (b) => b.runs === 4 && !b.extraType], ['1', 'They ran one', (b) => b.runs === 1 && !b.extraType],
  ['0', 'It was a dot ball', (b) => b.totalRuns === 0 && !b.isWicket], ['wicket', 'It took a wicket', (b) => b.isWicket],
];
const add = (a: Tally, b: Tally): Tally => ({ wins: a.wins + b.wins, ties: a.ties + b.ties, played: a.played + b.played, runs: a.runs + b.runs });
const NONE: Tally = { wins: 0, ties: 0, played: 0, runs: 0 };
const chance = (f: Tally) => Math.round((f.wins / f.played) * 100);

export interface Frozen { ball: Ball; at: MatchState }

/** The match exactly as it was before this ball. Null if its first balls are no longer in memory. */
export function freeze(ball: Ball, balls: Ball[], maxOvers: number): Frozen | null {
  const mine = balls.filter((b) => b.cycle === ball.cycle), first = mine[0];
  if (!first || first.innings !== 1 || first.over !== 1 || first.ballInOver !== 1) return null;
  return { ball, at: before({ cycle: ball.cycle, startSeq: first.seq - 1, maxOvers }, mine, ball.seq) };
}

/** Plays the match on from this ball, both ways, and shows how the chance of winning moves. */
export function Futures({ frozen, choice, label, tell }: { frozen: Frozen; choice: Outcome; label: string; tell?: string }) {
  const [[real, other], setBoth] = useState([NONE, NONE]);
  useEffect(() => {
    let done = 0, a = NONE, b = NONE, timer: ReturnType<typeof setTimeout>;
    const changed = change(frozen.at, choice);
    // In small slices, so the page stays smooth on a slow phone.
    const step = () => {
      a = add(a, playOn(frozen.at, frozen.ball, done, SLICE)); b = add(b, playOn(frozen.at, changed, done, SLICE));
      done += SLICE; setBoth([a, b]);
      if (done < FUTURES) timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [frozen, choice]);
  if (!real.played) return null;
  const team = TEAMS[currentInnings(frozen.at).team], finished = real.played >= FUTURES, shift = finished ? chance(other) - chance(real) : 0;
  return (
    <div className="mt-4">
      <p className="text-sm text-muted">{team.name}’s chance of winning, from that moment</p>
      {([['What really happened', real, 1], [label, other, 2]] as const).map(([name, f, n]) => (
        <div key={n} className="mt-2"><p className="flex justify-between font-bold"><span className={n === 2 ? 'font-hand text-lg' : ''}>{name}</span><span>{chance(f)}%</span></p>
          <div className="h-3 overflow-hidden rounded-full bg-raised"><div className="h-full transition-[width]" style={{ width: `${chance(f)}%`, background: `var(--series-${n})` }} /></div></div>
      ))}
      {finished && <div className="card mt-3 flex items-center justify-between gap-3"><span className="font-bold">Win chance swing</span><b className={`whitespace-nowrap text-xl ${shift > 0 ? 'text-four' : shift < 0 ? 'text-danger' : ''}`}>{shift > 0 ? '+' : shift < 0 ? '−' : ''}{plural(Math.abs(shift), 'point')}</b></div>}
      {finished && tell && <ShareShot text={`${tell} ${team.name}’s chance of winning: ${chance(real)}% → ${chance(other)}% (${shift > 0 ? '+' : shift < 0 ? '−' : ''}${plural(Math.abs(shift), 'point')}). Can you do better?`} />}
      <p className="mt-3 min-h-14 text-[15px]" aria-live="polite">{!finished ? <span className="text-muted">Playing futures…</span> : <><b>{Math.abs(shift) < 3 ? 'Barely a ripple.' : shift > 0 ? `That changes the match: ${shift} points of win chance gained.` : `That hurts: ${Math.abs(shift)} points of win chance lost.`}</b> {team.name} would average {Math.round(other.runs / other.played)} runs instead of {Math.round(real.runs / real.played)}.</>}</p>
      <p className="text-xs text-muted">Your browser rebuilt the match to this ball, then played it out {FUTURES.toLocaleString('en-IN')} times each way with the same luck. It’s our simulator’s estimate, good to about 3 points.</p>
    </div>
  );
}

function ShareShot({ text }: { text: string }) {
  const [note, setNote] = useState('');
  async function copy() {
    const all = `${text} ${location.origin}`;
    try { await navigator.clipboard.writeText(all); setNote('Copied. Paste it anywhere.'); track('share_shot'); } catch { setNote(`Copy this: ${all}`); }
  }
  return <div className="mt-2"><button className="chip" onClick={copy}><Share2 size={18} aria-hidden />Share my shot</button><p role="status" className="break-words text-sm font-bold">{note}</p></div>;
}

export function IfOnly({ ball, balls, state, onClose }: { ball: Ball | null; balls: Ball[]; state: MatchState | null; onClose: () => void }) {
  // Freeze the match as it was when the box opened, so live balls don't change the question.
  const [frozen, setFrozen] = useState<Frozen | null>(null), [choice, setChoice] = useState<Outcome | null>(null);
  useEffect(() => { setChoice(null); setFrozen(ball && state && freeze(ball, balls, state.maxOvers)); }, [ball]);
  return (
    <Dialog open={ball !== null} title="If only…" onClose={onClose}>
      <BackToLive balls={balls} onClose={onClose} />
      {!frozen ? <p>That match has scrolled out of memory. Try a ball from this one.</p> : <>
        <p className="text-[15px]"><b>Ball {ballName(frozen.ball)}.</b> {frozen.ball.commentary}</p>
        <p className="mb-2 mt-3 text-sm font-bold">What if instead…</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose what happened instead">{CHOICES.filter(([, , was]) => !was(frozen.ball)).map(([o, label]) => <button key={o} className="chip" aria-pressed={choice === o} onClick={() => setChoice(o)}>{label}</button>)}</div>
        {choice && <Futures key={choice} frozen={frozen} choice={choice} label="If only…" />}
      </>}
    </Dialog>
  );
}
