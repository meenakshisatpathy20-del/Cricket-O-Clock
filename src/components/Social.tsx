'use client';
// Chat, Ask the match and the leaderboard.
import { useEffect, useRef, useState } from 'react';
import { Flag, Mic, Send } from 'lucide-react';
import { buildFacts } from '../server/ai/facts.ts';
import { matchFacts, REFUSAL } from '../server/ai/match-facts.ts';
import { isBot, type Seat } from '../shared/seats.ts';
import type { ChatMessage, LeaderRow, StandRow } from '../shared/types.ts';
import { api, ApiError, useSession } from '../lib/api.ts';
import type { View } from '../lib/feed.ts';
import { plural } from '../lib/format.ts';
import { discard, isExpired, type Item, keep, post, sendAgain, useOutbox } from '../lib/outbox.ts';
import { Checked } from './Feed.tsx';
import { Shirt } from './Shirt.tsx';
import { Invite } from './Invite.tsx';
import { track } from './Analytics.tsx';

export function Chat({ matchId, messages, live, onLogin }: { matchId: string; messages: ChatMessage[] | null; live: boolean; onLogin: () => void }) {
  const session = useSession();
  const [text, setText] = useState(''), [error, setError] = useState(''), [sending, setSending] = useState(false), [wait, setWait] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const waiting = useOutbox().filter((i): i is Item & { kind: 'chat' } => i.kind === 'chat' && i.matchId === matchId && i.userId === session?.user.id);
  const [reported, setReported] = useState<string[]>([]), [thanks, setThanks] = useState('');
  useEffect(() => { try { setReported(JSON.parse(localStorage.getItem('coc:reported') ?? '[]')); } catch { /* starts empty */ } }, []);
  async function flag(id: string) {
    if (!session) return onLogin();
    // Gone for this fan at once; gone for everyone after three reports.
    try { await api(`/api/matches/${matchId}/chat/${id}/report`, {}); const all = [...reported, id].slice(-100); setReported(all); try { localStorage.setItem('coc:reported', JSON.stringify(all)); } catch { /* hidden until the page closes */ } setThanks('Thanks. You won’t see that message again. Once three fans report it, nobody will.'); } catch (err) { setThanks((err as ApiError).message); }
  }
  useEffect(() => { if (!thanks) return; const t = setTimeout(() => setThanks(''), 7000); return () => clearTimeout(t); }, [thanks]);
  // Open at the newest message, then follow new ones unless the fan has scrolled up to read. Their own waiting messages always show.
  const started = useRef(false), queued = waiting.length;
  useEffect(() => { const l = list.current; if (l && messages && (!started.current || l.scrollHeight - l.scrollTop - l.clientHeight < 160)) { l.scrollTop = l.scrollHeight; started.current = true; } }, [messages]);
  useEffect(() => { if (queued && list.current) list.current.scrollTop = list.current.scrollHeight; }, [queued]);
  // Without a connection nothing else redraws the page, so check once in a while whether a message has expired.
  const [, redraw] = useState(0);
  useEffect(() => { if (!waiting.length) return; const t = setInterval(() => redraw((n) => n + 1), 10_000); return () => clearInterval(t); }, [waiting.length]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return onLogin();
    if (!text.trim() || sending || wait) return;
    setError('');
    const item: Item = { kind: 'chat', id: crypto.randomUUID(), matchId, userId: session.user.id, at: Date.now(), text: text.trim() };
    const later = () => { if (keep(item)) setText(''); else setError('Too many things are waiting to send already.'); };
    if (!live) return later();
    setSending(true);
    try { await post(item); setText(''); track('chat'); } catch (err) {
      const x = err as ApiError;
      if (x.status === 0) later(); else if (x.status === 429) setWait(Math.ceil(x.retryAfterMs / 1000)); else setError(x.status === 422 ? 'Not sent: our moderation blocked it. Back your team without attacking anyone, then try again.' : x.message);
    } finally { setSending(false); }
  }
  return (
    <section className="pt-3" aria-label="Fan chat">
      <div ref={list} className="max-h-[52dvh] overflow-y-auto pr-1" role="log" aria-label="Messages" tabIndex={0}><ol className="grid gap-3">
        {messages === null && [1, 2, 3].map((i) => <li key={i} className="bone h-11" />)}
        {messages?.length === 0 && <li className="py-8 text-center text-muted"><span className="font-hand text-2xl text-ink">Quiet in the stands…</span><br />Be the first to shout.</li>}
        {messages?.filter((m) => !reported.includes(m.id)).map((m) => <li key={m.id} className="relative pr-11">{m.userId !== session?.user.id && <button className="absolute -top-2 right-0 grid size-11 place-items-center text-muted" onClick={() => flag(m.id)} aria-label={`Report the message from ${m.name}: ${m.text}`}><Flag size={16} aria-hidden /></button>}<Shirt shirt={m.shirt} size={22} /> <b className={`text-[15px] ${m.userId === session?.user.id ? 'text-four' : ''}`}>{m.userId === session?.user.id ? 'You' : m.name}</b> <time className="text-xs text-muted" dateTime={new Date(m.ts).toISOString()}>{new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time><p className="break-words">{m.text}</p></li>)}
        {waiting.map((i) => <li key={i.id} className="text-muted"><b className="text-[15px]">You</b> <span className={`text-xs ${isExpired(i) ? 'font-bold text-danger' : ''}`}>{isExpired(i) ? 'Expired (not sent)' : 'waiting to send'}</span><p className="break-words">{i.text}</p>
          {isExpired(i) && <div className="mt-1 flex gap-2"><button className="chip" onClick={() => sendAgain(i.id)}>Send it now</button><button className="chip" onClick={() => discard(i.id)}>Remove</button></div>}</li>)}
      </ol></div>
      <form className="mt-4 flex gap-2" onSubmit={send}>
        <input className="field" aria-label="Your message" placeholder={session ? 'Shout something' : 'Join in to chat'} maxLength={280} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" enterKeyHint="send" />
        <button className="btn" disabled={sending || wait > 0}><Send size={18} aria-hidden /> {sending ? 'Sending' : session ? 'Send' : 'Join'}</button>
      </form>
      <p role="status" className="mt-2 text-[15px] font-bold">{thanks}</p>
      <p role="alert" className="mt-2 min-h-6 text-[15px] font-bold text-danger">{wait > 0 ? `Easy, tiger! Five messages every 10 seconds. Try again in ${wait}s.` : error}</p>
    </section>
  );
}

interface Answer { answer: string; answered: boolean; evidence: string[]; source: 'ai' | 'facts' | 'phone'; blocked?: boolean }
/** A trick: it has a real answer, but not in this match, so we must refuse it. */
const TRICK = 'Who won the 1983 World Cup?';
const BAIT = [TRICK, 'Did Kohli score a century?', 'What happens in over 25?'];
const QUESTIONS = ['Who is winning?', 'Who is the top scorer?', 'Who has the most wickets?', 'What happened in the last over?', 'How many sixes?'];

export function Ask({ matchId, view, delayed, trick, onTrick }: { matchId: string; view: View; delayed: boolean; trick: boolean; onTrick: () => void }) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [listening, setListening] = useState(false), [canListen, setCanListen] = useState(false);
  const [log, setLog] = useState<{ q: string; a: Answer }[]>([]);
  useEffect(() => setCanListen('SpeechRecognition' in window || 'webkitSpeechRecognition' in window), []);
  async function ask(question: string, aloud = false) {
    if (question.trim().length < 2 || busy) return;
    if (view.status !== 'live' && view.state) {
      // No internet: the same facts and rules the server uses, worked out on this phone from the balls it has.
      const s = view.state, facts = matchFacts(question, s, buildFacts(s, view.balls.filter((b) => b.cycle === s.cycle), view.results)).map((f) => f.text);
      setQ(''); setError('');
      setLog((l) => [{ q: question, a: { answer: facts.join(' ') || REFUSAL, answered: facts.length > 0, evidence: facts, source: 'phone' as const } }, ...l].slice(0, 6));
      return;
    }
    setBusy(true); setError(''); setQ('');
    try {
      let blocked = false;
      const a = await api<Answer>(`/api/matches/${matchId}/ask`, { question, ...(delayed && view.state ? { seq: view.state.seq } : {}) }, (h) => { blocked = h.get('x-fact-check') === 'blocked'; });
      setLog((l) => [{ q: question, a: { ...a, blocked } }, ...l].slice(0, 6));
      track('ask', { answered: a.answered ? 1 : 0 });
      if (aloud) speechSynthesis.speak(new SpeechSynthesisUtterance(a.answer));
    } catch (err) { setError((err as Error).message); setQ(question); } finally { setBusy(false); }
  }
  // On a phone the answer would land below the screen, so bring it into view.
  const answers = useRef<HTMLDivElement>(null);
  useEffect(() => { if (log.length) answers.current?.querySelector('article')?.scrollIntoView({ block: 'center' }); }, [log]);
  // The judge tour opens this tab and asks the trick question itself.
  useEffect(() => { if (trick) { onTrick(); void ask(TRICK); } }, [trick]);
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
      <h2>Ask the match</h2><p className="mb-3 text-[15px] text-muted">Every number comes from the balls bowled. If the scorebook doesn’t know, neither do we.{delayed && ' While you match your TV, answers stop at the ball you’re watching.'}</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <input className="field" aria-label="Your question" placeholder="How many runs did…" maxLength={300} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
        {canListen && <button type="button" className="chip !px-3" aria-pressed={listening} aria-label={listening ? 'Listening' : 'Ask by voice'} onClick={listen} disabled={listening || busy}><Mic size={20} aria-hidden /></button>}
        <button className="btn" disabled={busy || q.trim().length < 2}>{busy ? 'Checking' : 'Ask'}</button>
      </form>
      <div className="scroller !my-3" role="group" aria-label="Suggested questions">{QUESTIONS.map((x) => <button key={x} className="chip" onClick={() => ask(x)} disabled={busy}>{x}</button>)}</div>
      <p className="text-sm font-bold">Now try to trick it. None of these are in this match:</p>
      <div className="mb-3 mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Trick questions">{BAIT.map((x) => <button key={x} className="chip" onClick={() => ask(x)} disabled={busy}>{x}</button>)}</div>
      {error && <p role="alert" className="mb-2 text-[15px] font-bold text-danger">{error}</p>}
      <div ref={answers} aria-live="polite" className="grid gap-2.5">
        {busy && <div className="card"><div className="bone mb-2 h-4 w-1/2" /><div className="bone h-6" /></div>}
        {log.map((x, i) => (
          <article key={`${log.length - i}-${x.q}`} className="card"><p className="text-sm text-muted">{x.q}</p><p className={`my-1 font-extrabold ${i ? '' : 'text-lg'}`}>{x.a.answer}</p>
            {x.a.blocked ? <span className="stamp">Hallucination blocked</span> : x.a.answered ? <Checked>Verified by scorebook</Checked> : <span className="stamp">Not in the scorebook!</span>}
            {x.a.blocked ? <p className="mt-1.5 text-sm">The AI said something the scorebook doesn’t. You’re seeing the scorebook instead.</p> : !x.a.answered && <p className="mt-1.5 text-sm">It refused instead of making something up.</p>}
            {x.a.evidence.length > 0 && <details className="text-sm text-muted"><summary className="flex min-h-11 cursor-pointer items-center">{x.a.source === 'ai' ? 'Worded by AI, checked against these facts' : x.a.source === 'phone' ? 'Worked out on your phone, up to the last ball you have' : 'Straight from the scorebook'}</summary><ul className="list-disc pl-5">{x.a.evidence.map((e) => <li key={e}>{e}</li>)}</ul></details>}
          </article>
        ))}
      </div>
    </section>
  );
}

/** Stand against stand: the fans in a stand add their points together, and it starts fresh every match. */
function StandBattle({ stands, seats, mine }: { stands: StandRow[]; seats: Seat[]; mine: string }) {
  const bots = (stand: string) => seats.filter((s) => s.seat[0] === stand && isBot(s)).length;
  const most = Math.max(1, ...stands.map((s) => s.points));
  return (
    <section className="card mt-3" aria-labelledby="stand-title"><h2 id="stand-title">Battle of the stands</h2>
      <p className="text-[15px] text-muted">Everyone in your stand scores together. It starts again every match. Bots fill in until more fans arrive, and never appear in the ranks above.</p>
      {stands.length === 0 ? <p className="mt-2">No stand has a fan yet. Take a seat on the Live tab and start one.</p> : <ol className="mt-3 grid gap-2.5">{stands.slice(0, 5).concat(stands.slice(5).filter((s) => s.stand === mine[0])).map((s) => (
        <li key={s.stand}><p className="flex justify-between"><span><b>Stand {s.stand}</b>{s.stand === mine[0] ? ' (yours)' : ''} <span className="text-sm text-muted">{plural(s.fans, 'fan')}{bots(s.stand) > 0 && ` (${plural(bots(s.stand), 'bot')})`}</span></span><b>{s.points}</b></p><div className="h-2.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full transition-[width]" style={{ width: `${(s.points / most) * 100}%`, background: s.stand === mine[0] ? 'var(--six)' : 'var(--series-1)' }} /></div></li>
      ))}</ol>}
      {mine && <Invite stand={mine[0]} />}
    </section>
  );
}

export function Ranks({ board, stands, seats, mySeat }: { board: LeaderRow[] | null; stands: StandRow[]; seats: Seat[]; mySeat: string }) {
  const me = useSession()?.user.id;
  return (
    <section className="pt-3" aria-label="Leaderboard"><h2 className="mb-2">Prediction ranks</h2>
      {board === null ? <div className="bone h-40" /> : board.length === 0 ? <p className="py-8 text-center text-muted"><span className="font-hand text-2xl text-ink">The top spot is empty!</span><br />Predict the next over and take it.</p> : (
        <div className="sheet" tabIndex={0} role="region" aria-label="Ranks table"><table>
          <thead><tr><th scope="col">Fan</th><th scope="col">Points</th><th scope="col">Streak</th><th scope="col">Exact</th></tr></thead>
          <tbody>{board.map((r) => <tr key={r.userId} className={r.userId === me ? 'outline-2 -outline-offset-2 outline-ink' : ''}><th scope="row"><span className="mr-2 inline-block w-6 text-muted">{r.rank}</span><Shirt shirt={r.shirt} /> <span className="inline-block max-w-28 truncate align-middle">{r.userId === me ? 'You' : r.name}</span></th><td><b>{r.points}</b></td><td>{r.streak ? `🔥 ${r.streak}` : '–'}</td><td>{r.accuracy}%</td></tr>)}</tbody>
        </table></div>
      )}
      <StandBattle stands={stands} seats={seats} mine={mySeat} />
      <p className="mt-3 text-[15px] text-muted">10 for the right range, 3 for the one beside it. “Exact” is how often a fan gets the right range. Points only, never money.</p>
    </section>
  );
}
