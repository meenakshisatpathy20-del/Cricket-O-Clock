'use client';
// Pick a free seat, then watch the live match from it.
import { useEffect, useRef, useState } from 'react';
import { currentInnings } from '../engine/rules.ts';
import { landing, PER_ROW, ROWS, seatId, seatName, standAt, STANDS } from '../shared/seats.ts';
import type { MatchState } from '../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import type { View } from '../lib/feed.ts';
import { ballName, plural } from '../lib/format.ts';
import { SeatView } from '../lib/seatview.ts';
import { Invite } from './Invite.tsx';
import { track } from './Analytics.tsx';

export function MySeat({ matchId, state, view, mySeat, stand, setStand, userId, onLogin }: { matchId: string; state: MatchState; view: View; mySeat: string; stand: string; setStand: (s: string) => void; userId?: string; onLogin: () => void }) {
  const [choosing, setChoosing] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<SeatView | null>(null);
  const inn = currentInnings(state), last = view.balls.at(-1), watching = Boolean(mySeat) && !choosing;
  const near = view.seats.filter((s) => s.seat[0] === mySeat[0] && s.userId !== userId).map((s) => s.name), people = near.join('|');
  useEffect(() => { if (!watching || !canvas.current) return; const s = new SeatView(canvas.current, mySeat); scene.current = s; return () => { s.destroy(); scene.current = null; }; }, [watching, mySeat]);
  useEffect(() => { scene.current?.setPeople(inn.team, inn.bowlingTeam, near); }, [watching, mySeat, inn.team, inn.bowlingTeam, people]);
  useEffect(() => { if (view.fresh && last) scene.current?.play(last); }, [view.fresh]);

  async function take(seat: string) {
    if (!userId) return onLogin();
    setBusy(seat); setError('');
    try { await api(`/api/matches/${matchId}/seats`, { seat }); setChoosing(false); track('take_seat'); } catch (err) { setError((err as ApiError).message); } finally { setBusy(''); }
  }
  if (watching) {
    const at = last?.runs === 6 ? landing(last) : null, into = at && standAt(...at);
    return (
      <section aria-label="The view from your seat">
        <canvas ref={canvas} className="block h-[250px] w-full" role="img" aria-label={`The live match seen from ${seatName(mySeat)}. The commentary describes every ball in words.`} />
        <div className="flex items-center justify-between gap-3 px-3.5 pt-2">
          <p className="text-sm"><b>{seatName(mySeat)}.</b> {into ? (into === mySeat[0] ? <b className="text-six">That six is coming into your stand!</b> : `Ball ${ballName(last!)} went into Stand ${into}.`) : near.length ? `${plural(near.length, 'fan')} near you.` : 'Nobody else in your stand yet.'}</p>
          <button className="chip" onClick={() => { setStand(mySeat[0]); setChoosing(true); }}>Move</button>
        </div>
        <div className="px-3.5"><Invite stand={mySeat[0]} /></div>
      </section>
    );
  }
  const taken = new Map(view.seats.map((s) => [s.seat, s]));
  return (
    <section className="px-3.5 pt-2" aria-labelledby="seat-title">
      <h2 id="seat-title">Pick your seat</h2>
      <p className="text-sm text-muted">Free, and only virtual. You’ll watch every ball from there, next to other fans.</p>
      <div className="scroller mt-2" role="group" aria-label="Stand">{STANDS.map((s) => <button key={s} className="chip !min-w-11 justify-center !px-0" aria-label={`Stand ${s}`} aria-pressed={stand === s} onClick={() => setStand(s)}>{s}</button>)}</div>
      <div className="mt-3 grid gap-1.5" role="group" aria-label={`Seats in stand ${stand}`}>
        {Array.from({ length: ROWS }, (_, i) => ROWS - 1 - i).map((row) => (
          <div key={row} className="grid grid-cols-7 gap-1.5">{Array.from({ length: PER_ROW }, (_, num) => {
            const id = seatId({ stand: STANDS.indexOf(stand), row, num }), who = taken.get(id), mine = id === mySeat;
            return <button key={id} className={`grid min-h-11 place-items-center rounded-t-xl rounded-b-md border text-sm font-bold ${mine ? 'border-ink bg-ink text-bg' : who ? 'border-line bg-raised text-muted' : 'border-control bg-surface'}`} disabled={Boolean(who) || Boolean(busy)} onClick={() => take(id)} aria-label={`${row + 1}-${num + 1}: row ${row + 1}, seat ${num + 1}${mine ? ', your seat' : who ? `, taken by ${who.name}` : ', free'}`}>{busy === id ? '…' : who && !mine ? who.name.slice(0, 2) : `${row + 1}-${num + 1}`}</button>;
          })}</div>
        ))}
      </div>
      <p className="mt-1.5 text-center text-xs text-muted">Row 1 is by the rope. The ground is this way ↓</p>
      {error && <p role="alert" className="mt-2 text-[15px] font-bold text-danger">{error}</p>}
      {mySeat && <button className="chip mt-2" onClick={() => setChoosing(false)}>Keep {seatName(mySeat)}</button>}
    </section>
  );
}
