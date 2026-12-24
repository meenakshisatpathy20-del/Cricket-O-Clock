'use client';
// The fans' player of the match. One vote each, changeable until the match ends.
import { useEffect, useState } from 'react';
import { mostVoted, shortlist } from '../engine/impact.ts';
import type { MatchState } from '../shared/types.ts';
import { api, useSession, type ApiError } from '../lib/api.ts';
import type { View } from '../lib/feed.ts';
import { plural } from '../lib/format.ts';
import { track } from './Analytics.tsx';

interface Votes { cycle: number; votes: Record<string, number>; mine: string | null; last: { names: string[]; votes: number } | null }

export function FansPlayer({ matchId, state, view, onLogin }: { matchId: string; state: MatchState; view: View; onLogin: () => void }) {
  const session = useSession(), live = view.status === 'live', me = session?.user.id;
  const [loaded, setLoaded] = useState<Votes | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState('');
  useEffect(() => {
    if (!live) return;
    let current = true;
    api<Votes>(`/api/matches/${matchId}/player-votes`).then((v) => current && setLoaded(v)).catch(() => {});
    return () => { current = false; };
  }, [matchId, live, me, state.cycle]);

  const votes = (view.playerVotes?.cycle === state.cycle ? view.playerVotes.votes : loaded?.cycle === state.cycle ? loaded.votes : null) ?? {};
  const mine = loaded?.cycle === state.cycle ? loaded.mine : null, list = shortlist(state, votes), total = Object.values(votes).reduce((a, b) => a + b, 0);
  const winner = mostVoted(votes), over = Boolean(state.result);

  async function vote(player: string) {
    if (!session) return onLogin();
    setBusy(player); setError('');
    try {
      const v = await api<Votes>(`/api/matches/${matchId}/player-votes`, { player, cycle: state.cycle });
      setLoaded(v); track('player_vote');
    } catch (err) { setError((err as ApiError).message); } finally { setBusy(''); }
  }
  return (
    <section className="card mt-3" aria-labelledby="player-title"><h2 id="player-title">Your player of the match</h2>
      <p className="text-[15px] text-muted">{over ? 'Voting has closed.' : 'One vote each. Change it any time before the match ends.'}</p>
      {over && winner && <p className="mt-1 font-bold">Fans chose {winner.names.join(' and ')} with {plural(winner.votes, 'vote')}{winner.names.length > 1 ? ' each' : ''}.</p>}
      {list.length === 0 ? <p className="mt-2">Nobody has scored or taken a wicket yet.</p> : (
        <ul className="mt-3 grid gap-2">{list.map((p) => {
          const n = votes[p.name] ?? 0;
          return (
            <li key={p.name}><button className={`relative flex min-h-12 w-full items-center gap-3 overflow-hidden rounded-xl border px-3 py-2 text-left ${mine === p.name ? 'border-ink' : 'border-control'}`} aria-pressed={mine === p.name} disabled={over || !live || Boolean(busy)} onClick={() => vote(p.name)}>
              {total > 0 && <span className="absolute inset-y-0 left-0 bg-raised transition-[width]" style={{ width: `${(n / total) * 100}%` }} aria-hidden />}
              <span className="relative min-w-0 flex-1"><b>{p.name}</b> <span className="text-sm">{p.team}</span><span className="block text-sm">{p.line}</span></span>
              <span className="relative flex-none text-sm font-bold">{mine === p.name ? 'Your vote · ' : ''}{n}</span>
            </button></li>
          );
        })}</ul>
      )}
      {!live && <p className="mt-2 text-sm font-bold">Voting needs a connection.</p>}
      {error && <p role="alert" className="mt-2 font-bold text-danger">{error}</p>}
      {loaded?.last && <p className="mt-3 text-sm text-muted">Last vote: {loaded.last.names.join(' and ')}, {plural(loaded.last.votes, 'vote')}{loaded.last.names.length > 1 ? ' each' : ''}.</p>}
    </section>
  );
}
