'use client';
// Chat, Ask the match and the leaderboard.
import { useEffect, useRef, useState } from 'react';
import { Mic, Send } from 'lucide-react';
import type { ChatMessage, LeaderRow } from '../shared/types.ts';
import { api, ApiError, useSession } from '../lib/api.ts';
import { track } from './Analytics.tsx';

export function Chat({ matchId, messages, onLogin }: { matchId: string; messages: ChatMessage[] | null; onLogin: () => void }) {
  const session = useSession();
  const [text, setText] = useState(''), [error, setError] = useState(''), [sending, setSending] = useState(false), [wait, setWait] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { const l = list.current; if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 160) l.scrollTop = l.scrollHeight; }, [messages]);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return onLogin();
    if (!text.trim() || sending || wait) return;
    setSending(true); setError('');
    try { await api(`/api/matches/${matchId}/chat`, { text }); setText(''); track('chat'); } catch (err) {
      const x = err as ApiError;
      if (x.status === 429) setWait(Math.ceil(x.retryAfterMs / 1000)); else setError(x.status === 422 ? 'Not sent: our moderation blocked it. Back your team without attacking anyone, then try again.' : x.message);
    } finally { setSending(false); }
  }
  return (
    <section className="pt-3" aria-label="Fan chat">
      <div ref={list} className="max-h-[52dvh] overflow-y-auto pr-1" role="log" aria-label="Messages" tabIndex={0}><ol className="grid gap-3">
        {messages === null && [1, 2, 3].map((i) => <li key={i} className="bone h-11" />)}
        {messages?.length === 0 && <li className="py-8 text-center text-muted"><span className="font-hand text-2xl text-ink">Quiet in the stands…</span><br />Be the first to shout.</li>}
        {messages?.map((m) => <li key={m.id}><b className={`text-[15px] ${m.userId === session?.user.id ? 'text-four' : ''}`}>{m.userId === session?.user.id ? 'You' : m.name}</b> <time className="text-xs text-muted" dateTime={new Date(m.ts).toISOString()}>{new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time><p className="break-words">{m.text}</p></li>)}
      </ol></div>
      <form className="mt-4 flex gap-2" onSubmit={send}>
        <input className="field" aria-label="Your message" placeholder={session ? 'Shout something' : 'Join in to chat'} maxLength={280} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" enterKeyHint="send" />
        <button className="btn" disabled={sending || wait > 0}><Send size={18} aria-hidden /> {sending ? 'Sending' : session ? 'Send' : 'Join'}</button>
      </form>
      <p role="alert" className="mt-2 min-h-6 text-[15px] font-bold text-danger">{wait > 0 ? `Easy, tiger! Five messages every 10 seconds. Try again in ${wait}s.` : error}</p>
    </section>
  );
}

interface Answer { answer: string; answered: boolean; evidence: string[]; source: 'ai' | 'facts' }
const QUESTIONS = ['Who is the top scorer?', 'Who is winning?', 'Who has the most wickets?', 'What happened in the last over?', 'How many sixes?', 'Who won the 1983 World Cup?'];

export function Ask({ matchId }: { matchId: string }) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [listening, setListening] = useState(false), [canListen, setCanListen] = useState(false);
  const [log, setLog] = useState<{ q: string; a: Answer }[]>([]);
  useEffect(() => setCanListen('SpeechRecognition' in window || 'webkitSpeechRecognition' in window), []);
  async function ask(question: string, aloud = false) {
    if (question.trim().length < 2 || busy) return;
    setBusy(true); setError(''); setQ('');
    try {
      const a = await api<Answer>(`/api/matches/${matchId}/ask`, { question });
      setLog((l) => [{ q: question, a }, ...l].slice(0, 6));
      track('ask', { answered: a.answered ? 1 : 0 });
      if (aloud) speechSynthesis.speak(new SpeechSynthesisUtterance(a.answer));
    } catch (err) { setError((err as Error).message); setQ(question); } finally { setBusy(false); }
  }
  function listen() {
    const Rec = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition, r = new Rec();
    r.lang = 'en-IN';
    r.onresult = (e: any) => void ask(e.results[0][0].transcript, true);
    r.onerror = (e: any) => setError(e.error === 'not-allowed' ? 'The microphone is blocked. Allow it in your browser, or type instead.' : 'I didn’t catch that. Try again, or type instead.');
    r.onend = () => setListening(false);
    setListening(true); setError(''); r.start();
  }
  return (
    <section className="pt-3" aria-label="Ask the match">
      <h2>Ask the match</h2><p className="mb-3 text-[15px] text-muted">Every number comes from the balls bowled. If the scorebook doesn’t know, neither do we.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <input className="field" aria-label="Your question" placeholder="How many runs did…" maxLength={300} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
        {canListen && <button type="button" className="chip !px-3" aria-pressed={listening} aria-label={listening ? 'Listening' : 'Ask by voice'} onClick={listen} disabled={listening || busy}><Mic size={20} aria-hidden /></button>}
        <button className="btn" disabled={busy || q.trim().length < 2}>{busy ? 'Checking' : 'Ask'}</button>
      </form>
      <div className="scroller !my-3" role="group" aria-label="Suggested questions">{QUESTIONS.map((x) => <button key={x} className="chip" onClick={() => ask(x)} disabled={busy}>{x}</button>)}</div>
      {error && <p role="alert" className="mb-2 text-[15px] font-bold text-danger">{error}</p>}
      <div aria-live="polite" className="grid gap-2.5">
        {busy && <div className="card"><div className="bone mb-2 h-4 w-1/2" /><div className="bone h-6" /></div>}
        {log.map((x, i) => (
          <article key={`${log.length - i}-${x.q}`} className="card"><p className="text-sm text-muted">{x.q}</p><p className={`my-1 font-extrabold ${i ? '' : 'text-lg'}`}>{x.a.answer}</p>
            {x.a.evidence.length > 0 && <details className="text-sm text-muted"><summary className="flex min-h-11 cursor-pointer items-center">{x.a.source === 'ai' ? 'Worded by AI, checked against these facts' : 'Straight from the scorebook'}</summary><ul className="list-disc pl-5">{x.a.evidence.map((e) => <li key={e}>{e}</li>)}</ul></details>}
          </article>
        ))}
      </div>
    </section>
  );
}

export function Ranks({ board }: { board: LeaderRow[] | null }) {
  const me = useSession()?.user.id;
  return (
    <section className="pt-3" aria-label="Leaderboard"><h2 className="mb-2">Prediction ranks</h2>
      {board === null ? <div className="bone h-40" /> : board.length === 0 ? <p className="py-8 text-center text-muted"><span className="font-hand text-2xl text-ink">The top spot is empty!</span><br />Predict the next over and take it.</p> : (
        <div className="sheet" tabIndex={0} role="region" aria-label="Ranks table"><table>
          <thead><tr><th scope="col">Fan</th><th scope="col">Points</th><th scope="col">Streak</th><th scope="col">Exact</th></tr></thead>
          <tbody>{board.map((r) => <tr key={r.userId} className={r.userId === me ? 'outline-2 -outline-offset-2 outline-ink' : ''}><th scope="row"><span className="mr-2 inline-block w-6 text-muted">{r.rank}</span><span className="inline-block max-w-32 truncate align-bottom">{r.userId === me ? 'You' : r.name}</span></th><td><b>{r.points}</b></td><td>{r.streak ? `🔥 ${r.streak}` : '–'}</td><td>{r.accuracy}%</td></tr>)}</tbody>
        </table></div>
      )}
      <p className="mt-3 text-[15px] text-muted">10 for the right range, 3 for the one beside it. “Exact” is how often a fan gets the right range. Points only, never money.</p>
    </section>
  );
}
