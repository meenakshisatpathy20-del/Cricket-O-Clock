'use client';
// The fan's own card: shirt, level, record and badges.
import { useEffect, useState } from 'react';
import { Award, Lock } from 'lucide-react';
import type { Badge, FanStats, levelFor } from '../engine/badges.ts';
import { isGuest } from '../shared/guest.ts';
import { parseShirt } from '../shared/shirt.ts';
import { TEAMS } from '../shared/teams.ts';
import { api, setSession, useSession, type ApiError, type Session } from '../lib/api.ts';
import { plural } from '../lib/format.ts';
import { clearFor, useOutbox } from '../lib/outbox.ts';
import { Dialog } from './Dialogs.tsx';
import { Shirt } from './Shirt.tsx';

export interface Card { stats: FanStats; level: ReturnType<typeof levelFor>; badges: Badge[] }

export function PlayerCard({ matchId, open, onClose }: { matchId: string; open: boolean; onClose: () => void }) {
  const session = useSession(), user = session?.user, unsent = useOutbox().filter((i) => i.userId === user?.id).length;
  const [card, setCard] = useState<Card | null>(null), [error, setError] = useState('');
  useEffect(() => { if (!open) return; setError(''); api<Card>(`/api/matches/${matchId}/me`).then(setCard, (e: ApiError) => setError(e.message)); }, [open, matchId, user?.id]);
  if (!user) return null;
  return (
    <Dialog open={open} title="Your player card" onClose={onClose}>
      <div className="flex items-center gap-4"><Shirt shirt={user.shirt} size={84} />
        <div className="min-w-0"><p className="truncate font-hand text-2xl">{user.name}</p>{card && <p className="font-bold">Level {card.level.number}: {card.level.name}</p>}
          <p className="break-words text-sm text-muted">{isGuest(user) ? 'You’re a guest. Your points live on this device only.' : user.email}{user.role === 'admin' ? ' (admin)' : ''}</p></div>
      </div>
      {isGuest(user) && <KeepPoints session={session!} />}
      <ShirtPicker key={user.shirt} session={session!} />
      {error && !card && <p role="alert" className="mt-3 font-bold text-danger">{error}</p>}
      {!card && !error && <div className="bone mt-3 h-40" />}
      {card && <>
        {card.level.next && <div className="mt-4"><p className="text-sm">{plural(card.level.next.at - card.stats.points, 'point')} to {card.level.next.name}</p><div className="mt-1 h-2.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-six" style={{ width: `${((card.stats.points - card.level.from) / (card.level.next.at - card.level.from)) * 100}%` }} /></div></div>}
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center">{([['Points', card.stats.points], ['Exact', `${card.stats.exact} of ${card.stats.played}`], ['Best streak', card.stats.bestStreak]] as const).map(([k, v]) => <div key={k} className="flex flex-col-reverse rounded-xl bg-raised p-2"><dt className="text-sm">{k}</dt><dd className="font-extrabold">{v}</dd></div>)}</dl>
        <h3 className="mt-4 font-bold">Badges: {card.badges.filter((b) => b.have >= b.need).length} of {card.badges.length}</h3>
        <ul className="mt-1 grid gap-1">{card.badges.map((b) => { const won = b.have >= b.need; return (
          <li key={b.id} className="flex items-center gap-3 border-b border-line py-1.5">{won ? <Award size={22} className="flex-none text-six" aria-hidden /> : <Lock size={18} className="mx-0.5 flex-none text-muted" aria-hidden />}
            <span className="min-w-0 flex-1"><b>{b.name}</b><span className="block text-sm text-muted">{b.how}</span></span><span className="flex-none text-sm font-bold">{won ? 'Won' : `${b.have}/${b.need}`}</span></li>); })}</ul>
      </>}
      {unsent > 0 && <p className="mt-4 text-sm font-bold">{plural(unsent, 'thing')} you did offline {unsent === 1 ? 'has' : 'have'} not been sent. Logging out deletes {unsent === 1 ? 'it' : 'them'} from this phone.</p>}
      <button className="btn mt-4 w-full" onClick={() => { clearFor(user.id); setSession(null); setCard(null); onClose(); }}>Log out</button>
    </Dialog>
  );
}

/** Turns a guest into a full account without losing anything. */
function KeepPoints({ session }: { session: Session }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError('');
    try { setSession(await api<Session>('/api/auth/keep', Object.fromEntries(new FormData(e.currentTarget)))); } catch (err) { setError((err as ApiError).message); setBusy(false); }
  }
  return (
    <details className="mt-3 rounded-xl bg-raised px-3">
      <summary className="flex min-h-11 cursor-pointer items-center font-bold">Keep my points on any device</summary>
      <form className="grid gap-2 pb-3" onSubmit={save}>
        <label className="grid gap-1 text-sm font-bold">Email<input className="field font-medium" name="email" type="email" autoComplete="email" required /></label>
        <label className="grid gap-1 text-sm font-bold">New password<input className="field font-medium" name="password" type="password" autoComplete="new-password" minLength={6} required /></label>
        {error && <p role="alert" className="font-bold text-danger">{error}</p>}
        <button className="btn" disabled={busy || !session}>{busy ? 'Saving…' : 'Save my account'}</button>
      </form>
    </details>
  );
}

function ShirtPicker({ session }: { session: Session }) {
  const now = parseShirt(session.user.shirt), [team, setTeam] = useState(now?.team ?? 'IND'), [number, setNumber] = useState(String(now?.number ?? 7));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { const { user } = await api<{ user: Session['user'] }>('/api/auth/me', { shirt: `${team}-${Number(number)}` }); setSession({ ...session, user }); } catch (err) { setError((err as ApiError).message); setBusy(false); }
  }
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={save}>
      <label className="grid min-w-0 flex-1 gap-1 text-sm font-bold">Colours<select className="field font-medium" value={team} onChange={(e) => setTeam(e.target.value)}>{Object.values(TEAMS).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</select></label>
      <label className="grid w-20 gap-1 text-sm font-bold">Number<input className="field font-medium" type="number" inputMode="numeric" min={0} max={99} required value={number} onChange={(e) => setNumber(e.target.value)} /></label>
      <button className="chip" disabled={busy}>{busy ? 'Saving…' : 'Wear it'}</button>
      {error && <p role="alert" className="w-full font-bold text-danger">{error}</p>}
    </form>
  );
}
