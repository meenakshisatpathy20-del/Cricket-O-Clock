'use client';
// Face the same ball the batter just faced. Your timing decides the shot, then the real match is replayed from it.
import { useEffect, useRef, useState } from 'react';
import type { Ball, MatchState } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { currentInnings } from '../engine/rules.ts';
import { swing } from '../engine/ifonly.ts';
import type { Outcome } from '../engine/simulator.ts';
import { ballName, plural } from '../lib/format.ts';
import { track } from './Analytics.tsx';
import { BackToLive } from './BackToLive.tsx';
import { Dialog } from './Dialogs.tsx';
import { freeze, type Frozen, Futures } from './IfOnly.tsx';

const RUN_UP = 1100, W = 320, H = 250, HIT_Y = 196;
const SAID: Partial<Record<Outcome, string>> = { '6': 'SIX!', '4': 'FOUR!', '1': 'One run', '0': 'Dot ball', wicket: 'BOWLED!' };
const LABEL: Partial<Record<Outcome, string>> = { '6': 'If you’d hit that six', '4': 'If you’d hit that four', '1': 'If you’d taken that single', '0': 'If you’d played that dot', wicket: 'If you’d been bowled' };

const TOLD: Partial<Record<Outcome, string>> = { '6': 'hit a SIX!', '4': 'hit a FOUR!', '1': 'took a single.', '0': 'survived a dot ball.', wicket: 'got bowled!' };

/** A ball shared by a friend, with the balls before it and the shot to beat. */
export interface Challenge { balls: Ball[]; maxOvers: number; shot: Outcome }

export function PlayBall({ ball, balls, ready, state, challenge, onClose }: { ball: Ball | null; balls: Ball[]; ready: boolean; state: MatchState | null; challenge: Challenge | null; onClose: () => void }) {
  const [frozen, setFrozen] = useState<Frozen | null>(null), [phase, setPhase] = useState<'ready' | 'bowling' | 'done'>('ready'), [shot, setShot] = useState<{ outcome: Outcome; error: number | null } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null), arrives = useRef(0), travel = useRef(800), frame = useRef(0);
  useEffect(() => { setPhase('ready'); setShot(null); setFrozen(ball && (challenge ? freeze(ball, challenge.balls, challenge.maxOvers) : state && freeze(ball, balls, state.maxOvers))); return () => cancelAnimationFrame(frame.current); }, [ball]);

  function finish(error: number | null) {
    cancelAnimationFrame(frame.current);
    const outcome = swing(error, frozen!.at.freeHit);
    setShot({ outcome, error }); setPhase('done'); track('play_ball', { outcome });
    paint(error === null ? 1.25 : 1 + error / travel.current, outcome);
  }
  function bowl() {
    setShot(null); setPhase('bowling');
    // The pace changes each time, so you have to watch the ball and not count.
    travel.current = 620 + Math.random() * 420;
    arrives.current = performance.now() + RUN_UP + travel.current;
    const step = (now: number) => {
      if (now > arrives.current + 260) return finish(null);
      paint(1 - (arrives.current - now) / travel.current);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }
  function hit(e: { timeStamp: number }) {
    // The browser's own time for the tap, so a slow frame doesn't spoil good timing.
    const error = e.timeStamp - arrives.current;
    if (error > -travel.current) finish(error);
  }
  /** The batter's view. `t` is 0 when the bowler lets go and 1 when the ball should be hit. */
  function paint(t: number, outcome?: Outcome) {
    const el = canvas.current, g = el?.getContext('2d');
    if (!el || !g || !frozen) return;
    if (el.width !== W * 2) { el.width = W * 2; el.height = H * 2; }
    g.setTransform(2, 0, 0, 2, 0, 0);
    const css = getComputedStyle(document.documentElement), c = (n: string) => css.getPropertyValue(n).trim(), inn = currentInnings(frozen.at), ink = c('--text');
    const line = (p: number[][], w: number, col: string) => { g.beginPath(); p.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = col; g.stroke(); };
    const disc = (x: number, y: number, r: number, fill: string | null, col = ink, w = 2) => { g.beginPath(); g.arc(x, y, r, 0, 7); if (fill) { g.fillStyle = fill; g.fill(); } g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
    g.fillStyle = c('--raised'); g.fillRect(0, 0, W, 60); g.fillStyle = c('--turf'); g.fillRect(0, 58, W, H);
    for (let i = 0; i < 80; i++) disc((i % 20) * 16.5 + (i % 40 < 20 ? 3 : 11), 9 + Math.floor(i / 20) * 14, 4.6, (i * 7) % 5 < 2 ? TEAMS[inn.team].accent : TEAMS[inn.bowlingTeam].accent, ink, 0.7);
    g.beginPath(); g.moveTo(140, 66); g.lineTo(180, 66); g.lineTo(262, H); g.lineTo(58, H); g.closePath(); g.fillStyle = '#dcc48d'; g.fill();
    line([[88, HIT_Y + 14], [232, HIT_Y + 14]], 2.5, '#fff');
    // Bowler: runs in, then arm over.
    const run = Math.min(1, Math.max(0, 1 + (t * travel.current) / RUN_UP)), bx = 176, by = 66 + run * 12, arm = t < 0 ? -0.6 : Math.PI, shirt = TEAMS[inn.bowlingTeam].accent;
    const leg = t < 0 ? Math.sin(run * 26) * 7 : 6;
    line([[bx - leg, by + 22], [bx, by + 6], [bx + leg, by + 22]], 4, ink); line([[bx, by + 6], [bx, by - 10]], 12, ink); line([[bx, by - 10], [bx, by + 6]], 9, shirt);
    line([[bx, by - 9], [bx + Math.sin(arm) * 15 - 3, by - 9 + Math.cos(arm) * 17]], 4, shirt); disc(bx, by - 20, 6, '#b97a4e', ink, 1.5);
    // Where to hit it.
    disc(160, HIT_Y, 21, null, c('--six'), 4);
    if (t >= 0 && !outcome) {
      // Falls, bounces two thirds of the way down, then rises to the bat. Things grow faster as they come closer.
      const near = t ** 1.7, x = 172 - 12 * near, bounce = 0.66, y = 70 + (HIT_Y - 70) * near - (t < bounce ? Math.cos((t / bounce) * (Math.PI / 2)) * 14 : 0);
      disc(x, y, 3 + near * 13, '#d92638', ink, 1.6); line([[x - near * 6, y - near * 9], [x + near * 6, y + near * 9]], 1.5, '#fff');
    }
    if (outcome) {
      g.font = '700 42px Kalam'; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = c('--bg'); g.strokeText(SAID[outcome]!, 160, 140);
      g.fillStyle = c(outcome === '6' ? '--six' : outcome === '4' ? '--four' : outcome === 'wicket' ? '--wicket' : '--text'); g.fillText(SAID[outcome]!, 160, 140);
    }
  }
  useEffect(() => { if (frozen && phase === 'ready') paint(-1); }, [frozen, phase]);

  const real = frozen?.ball, did = real && (real.isWicket ? `was out ${real.wicketType}` : real.runs ? `made ${real.runs}` : 'didn’t score');
  return (
    <Dialog open={ball !== null} title="Play this ball" onClose={onClose}>
      <BackToLive balls={balls} ready={ready} onClose={onClose} />
      {!frozen || !real ? <p>This match is still loading. Try again in a moment.</p> : <>
        {challenge && <p className="mb-2 font-hand text-xl">Your friend {TOLD[challenge.shot]} Can you beat it?</p>}
        <p className="text-[15px]">You’re <b>{real.batter}</b>, facing <b>{real.bowler}</b>. {TEAMS[currentInnings(frozen.at).team].name} {currentInnings(frozen.at).runs}/{currentInnings(frozen.at).wickets}, ball {ballName(real)}{frozen.at.freeHit ? ', and it’s a free hit' : ''}.</p>
        <canvas ref={canvas} className="mx-auto mt-3 block w-full max-w-[380px] touch-manipulation rounded-xl" style={{ aspectRatio: `${W} / ${H}` }} onPointerDown={(e) => { if (phase === 'bowling') hit(e.nativeEvent); }} role="img" aria-label="The ball comes towards you. Hit it when it reaches the ring." />
        {/* One button in one place, so a keyboard player never loses it. */}
        <button className="btn mt-3 w-full !min-h-14 !text-lg" onPointerDown={(e) => { if (phase === 'bowling') hit(e.nativeEvent); }} onClick={(e) => { if (phase !== 'bowling') { if (performance.now() - arrives.current > 500 || !shot) bowl(); } else if (e.detail === 0) hit(e.nativeEvent); }}>{phase === 'bowling' ? 'HIT!' : shot ? 'Face it again' : 'I’m ready, bowl!'}</button>
        <p className="mt-2 min-h-12 text-[15px]" aria-live="polite">{!shot ? 'Hit when the ball fills the ring. Perfect timing is six, then four, one, dot. Miss and you’re bowled.' : <><b>{shot.error === null ? 'No shot!' : Math.abs(shot.error) < 8 ? 'Perfect timing.' : `${plural(Math.round(Math.abs(shot.error)), 'millisecond')} ${shot.error < 0 ? 'early' : 'late'}.`}</b> {real.batter} {did}.</>}</p>
        {shot && <Futures key={`${shot.outcome}${shot.error}`} frozen={frozen} choice={shot.outcome} label={LABEL[shot.outcome]!} tell={{ did: TOLD[shot.outcome]!, link: `${location.origin}/match/${real.matchId}?ball=${real.seq}&shot=${shot.outcome}` }} rival={challenge?.shot} />}
        <p className="mt-2 text-xs text-muted">Just for fun: it never changes the real score or the leaderboard.</p>
      </>}
    </Dialog>
  );
}
