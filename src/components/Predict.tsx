'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bucket, MatchState } from '../shared/types.ts';
import { BUCKETS } from '../shared/types.ts';
import { ballsToLock, nextOver } from '../engine/predictions.ts';
import { currentInnings } from '../engine/rules.ts';
import { api, ApiError, useSession } from '../lib/api.ts';
import type { View } from '../lib/feed.ts';
import { plural } from '../lib/format.ts';
import { keep, useOutbox } from '../lib/outbox.ts';
import { track } from './Analytics.tsx';

interface Saved { id: string; cycle: number; innings: number; over: number; bucket: Bucket; savedAtSeq: number; lockedAtSeq: number | null; status: 'open' | 'settled' | 'void'; overRuns: number | null; points: number | null }
const MOOD: Record<Bucket, string> = { '0-5': 'tight', '6-10': 'steady', '11+': 'fireworks' };

/** `compact` is the phone version under the score: one or two short lines in a fixed space, so nothing below it jumps. */
export function Predict({ compact = false, matchId, state, view, delayed, glow, onLogin }: { compact?: boolean; matchId: string; state: MatchState; view: View; delayed: boolean; glow: boolean; onLogin: () => void }) {
  const session = useSession();
  const waiting = useOutbox();
  const [mine, setMine] = useState<Saved[]>([]);
  const [saving, setSaving] = useState<Bucket | null>(null);
  const [error, setError] = useState('');
  const over = nextOver(state), left = ballsToLock(state), key = `${over.cycle}-${over.innings}-${over.over}`;
  const load = useCallback(async () => { if (session) setMine((await api<{ predictions: Saved[] }>(`/api/matches/${matchId}/predictions`)).predictions); else setMine([]); }, [session, matchId]);
  useEffect(() => { load().catch(() => {}); }, [load, view.settled, view.votes, key, waiting.length]);
  useEffect(() => setError(''), [key]);

  const title = `Runs in over ${over.over}${over.cycle !== state.cycle ? ' of the next match' : over.innings !== state.innings ? ' of the chase' : ''}?`;
  const current = mine.find((p) => `${p.cycle}-${p.innings}-${p.over}` === key);
  const done = mine.find((p) => p.status !== 'open');
  const inn = currentInnings(state), running = inn.overs.at(-1), v = view.votes;
  const total = v ? BUCKETS.reduce((n, b) => n + v.votes[b], 0) : 0;
  const showVotes = v && total > 0 && v.cycle === state.cycle && v.innings === state.innings && v.over === inn.overs.length && !inn.closed;

  const queued = waiting.find((i) => i.kind === 'predict' && i.userId === session?.user.id && i.matchId === matchId && `${i.cycle}-${i.innings}-${i.over}` === key);
  // A visitor's first tap isn't wasted: it is remembered, and saved as soon as they join.
  const [picked, setPicked] = useState<{ key: string; bucket: Bucket; at: number } | null>(null);
  const chosen = current?.bucket ?? (queued?.kind === 'predict' ? queued.bucket : undefined) ?? (!session && picked?.key === key ? picked.bucket : undefined);
  const joined = useRef(Boolean(session));
  useEffect(() => {
    if (session && !joined.current && picked && Date.now() - picked.at < 180_000) { if (picked.key === key) void choose(picked.bucket).then(load).catch(() => {}); else setError('That over began while you were joining. Pick again for this one.'); }
    joined.current = Boolean(session);
    if (session) setPicked(null);
  }, [session]);

  async function choose(bucket: Bucket) {
    if (!session) { setPicked({ key, bucket, at: Date.now() }); return onLogin(); }
    setError('');
    const later = () => { if (!keep({ kind: 'predict', id: crypto.randomUUID(), matchId, userId: session.user.id, at: Date.now(), ...over, bucket })) setError('Too many things are waiting to send already.'); };
    if (view.status !== 'live') return later();
    setSaving(bucket);
    try {
      const { prediction } = await api<{ prediction: Saved }>(`/api/matches/${matchId}/predictions`, { ...over, bucket });
      setMine((m) => [prediction, ...m]);
      track('predict', { bucket });
    } catch (err) { if ((err as ApiError).status === 0) return later(); setError((err as ApiError).message); if ((err as ApiError).status === 409) load().catch(() => {}); } finally { setSaving(null); }
  }

  return (
    <section className={`card ${compact ? '!px-3 !py-2.5' : ''}`} aria-labelledby="predict-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="predict-title" tabIndex={-1} className={compact ? 'whitespace-nowrap !text-[17px]' : ''} aria-label={title}>{compact && title.length > 20 ? `${over.cycle !== state.cycle ? 'Next match' : 'Chase'}, over ${over.over}?` : title}</h2>
        <span className="whitespace-nowrap border-b-[3px] border-six pb-0.5 text-sm font-bold">{current ? 'Locked in' : queued ? 'Waiting to send' : left ? `Locks in ${plural(left, 'ball')}` : 'Locks next ball'}</span>
      </div>
      {delayed ? <p className="mt-3 text-muted">Predictions use the live match, so they are off while your feed is held back for TV.</p> : (
        <div className={`${compact ? 'mt-2' : 'mt-3'} grid grid-cols-3 gap-2`} role="group" aria-label="Choose a range of runs">
          {BUCKETS.map((b) => (
            <button key={b} className={`pick ${glow ? 'glow' : ''}`} aria-pressed={chosen === b} disabled={Boolean(current || queued) || saving !== null} onClick={() => choose(b)}>
              <b className="block text-[22px] font-extrabold leading-tight">{b.replace('-', '–')}</b><span className="text-[13px]">{saving === b ? 'Saving…' : MOOD[b]}</span>
            </button>
          ))}
        </div>
      )}
      {compact ? <div className="mt-1.5 min-h-10 text-[13px] leading-5">
        {error ? <p role="alert" className="font-bold text-danger">{error}</p> : <p className={queued || !session && chosen ? 'font-bold' : 'text-muted'} role={queued ? 'status' : undefined}>
          {current ? <>Receipt: saved after ball #{current.savedAtSeq}, before the over.</> : queued ? <>Saved on this phone. Counts if it’s sent before the over begins.</> : !session && chosen ? <>You picked {chosen.replace('-', '–')}. Join and we’ll save it.</> : showVotes && mine.length ? <>Fans and bots on over {v.over}: {BUCKETS.map((b) => `${b.replace('-', '–')} ${Math.round((v.votes[b] / total) * 100)}%`).join(', ')}</> : <>{!done && 'Guess all the runs in that over. '}Right range 10 points, the one beside it 3.</>}</p>}
        {done && <p role="status">{done.status === 'void' ? <>Over {done.over} was never bowled, so it was cancelled.</> : <>Over {done.over} went for {done.overRuns}: <b className={done.points === 10 ? 'text-four' : ''}>+{done.points} points</b>{done.lockedAtSeq && <span className="text-muted"> (locked at ball #{done.lockedAtSeq})</span>}</>}</p>}
      </div> : <>
      {error && <p role="alert" className="mt-2 text-[15px] font-bold text-danger">{error}</p>}
      {queued && !current && <p className="mt-2 text-sm font-bold" role="status">Saved on this phone. We’ll send it when you’re back. It counts if it arrives before the over begins.</p>}
      {current && <p className="mt-2 text-sm text-muted">Receipt: saved after ball #{current.savedAtSeq}, before the over began.</p>}
      {showVotes && (
        <div className="mt-3 text-sm"><p className="text-muted">Over {v.over} is on ({plural(running!.runs, 'run')} so far). Fans and bots said:</p>
          <p className="mt-0.5 flex gap-4 font-bold">{BUCKETS.map((b) => <span key={b}>{b.replace('-', '–')}: {Math.round((v.votes[b] / total) * 100)}%</span>)}</p></div>
      )}
      {done && (
        <p className="mt-3 border-t border-line pt-3 text-[15px]" role="status">
          {done.status === 'void' ? <>Over {done.over} was never bowled, so your prediction was cancelled.</> : <>Over {done.over} went for <b>{done.overRuns}</b>. You said {done.bucket.replace('-', '–')}: <b className={done.points === 10 ? 'text-four' : ''}>+{done.points} points</b>.{done.lockedAtSeq && <span className="block text-sm text-muted">Fair play: saved after ball #{done.savedAtSeq}, locked at ball #{done.lockedAtSeq}.</span>}</>}
        </p>
      )}
      {!session && !delayed && <p className="mt-2 text-sm text-muted">Guess all the runs in that over, extras included. 10 points for the right range, 3 for the one beside it. Points only, never money.</p>}</>}
    </section>
  );
}
