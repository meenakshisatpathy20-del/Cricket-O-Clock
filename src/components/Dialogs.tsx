'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api, ApiError, joinAsGuest, type Session, setSession } from '../lib/api.ts';
import { track } from './Analytics.tsx';

export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); else if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label={title}>
      <div className="mb-3 flex items-center justify-between"><h2 className="!text-xl">{title}</h2><button className="grid size-11 place-items-center rounded-full" onClick={onClose} aria-label="Close"><X aria-hidden /></button></div>
      {open && children}
    </dialog>
  );
}

export function AuthDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup'), [busy, setBusy] = useState(''), [error, setError] = useState('');
  async function run(what: string, job: () => Promise<void>) {
    setBusy(what); setError('');
    try { await job(); track('signup'); onClose(); } catch (err) { setError((err as ApiError).message); } finally { setBusy(''); }
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    void run('form', async () => setSession(await api<Session>(`/api/auth/${mode}`, f)));
  }
  return (
    <Dialog open={open} title={mode === 'signup' ? 'Join the crowd' : 'Welcome back'} onClose={onClose}>
      <button className="btn w-full" disabled={Boolean(busy)} onClick={() => run('guest', joinAsGuest)}>{busy === 'guest' ? 'Finding you a seat…' : 'Play as a guest, one tap'}</button>
      <p className="my-3 text-center text-sm text-muted">or use your email, to keep your points on any device</p>
      <form className="grid gap-3" onSubmit={submit}>
        {mode === 'signup' && <label className="grid gap-1 text-sm font-bold">Name<input className="field font-medium" name="name" autoComplete="nickname" required maxLength={40} /></label>}
        <label className="grid gap-1 text-sm font-bold">Email<input className="field font-medium" name="email" type="email" autoComplete="email" required /></label>
        <label className="grid gap-1 text-sm font-bold">Password<input className="field font-medium" name="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 6 : 1} required /></label>
        {error && <p role="alert" className="font-bold text-danger">{error}</p>}
        <button className="btn" disabled={Boolean(busy)}>{busy === 'form' ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Log in'}</button>
      </form>
      <button className="mt-3 min-h-11 w-full text-[15px] font-bold underline" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); }}>{mode === 'signup' ? 'I already have an account' : 'I’m new here'}</button>
      <p className="mt-1 text-center text-xs text-muted">We store your name, email, scrambled password, predictions and chat. Nothing is sold and there are no ads.</p>
    </Dialog>
  );
}

function Crashes() {
  const [list, setList] = useState<{ message: string; times: number; lastAt: string }[] | null>(null), [problem, setProblem] = useState('');
  return (
    <div className="mt-3"><button className="chip" onClick={() => api<{ crashes: NonNullable<typeof list> }>('/api/crashes').then((r) => setList(r.crashes), (e) => setProblem((e as Error).message))}>Show crash reports</button>
      {problem && <p role="alert" className="mt-2 text-sm font-bold text-danger">{problem}</p>}
      {list && (list.length ? <ul className="mt-2 grid gap-1 text-sm">{list.map((c) => <li key={c.message} className="break-words"><b>{c.times}×</b> {c.message} <span className="text-muted">{new Date(c.lastAt).toLocaleString()}</span></li>)}</ul> : <p className="mt-2 text-sm">None.</p>)}</div>
  );
}
const FORCE = [['0', 'Dot'], ['1', '1'], ['4', '4'], ['6', '6'], ['wicket', 'Wicket'], ['wide', 'Wide'], ['noball', 'No-ball'], ['end-innings', 'End innings']];
export function AdminBar({ matchId }: { matchId: string }) {
  const [note, setNote] = useState('');
  const force = async (outcome: string) => { try { setNote(''); await api(`/api/matches/${matchId}/simulate`, { outcome }); } catch (err) { setNote((err as Error).message); } };
  return <section className="card mx-3.5 mt-3" aria-label="Admin controls"><p className="mb-2 text-sm font-bold">Admin: choose the next ball</p><div className="flex flex-wrap gap-2">{FORCE.map(([o, l]) => <button key={o} className="chip" onClick={() => force(o)}>{l}</button>)}</div>{note && <p role="alert" className="mt-2 text-danger">{note}</p>}<Crashes /></section>;
}
