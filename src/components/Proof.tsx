'use client';
// Every claim we make, with a button that checks it on the live site.
import { useEffect, useRef, useState } from 'react';
import { currentInnings, replay, scoreOf } from '../engine/rules.ts';
import type { Ball, MatchState } from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { Brand } from './Brand.tsx';
import { track } from './Analytics.tsx';

const FANS = 50, CUT = 10, SECONDS = 20;
type Light = 'idle' | 'live' | 'cut';
interface FanLog { seqs: number[]; slowest: number }
interface Result { balls: number; missed: number; repeated: number; disorder: number; slowest: number; median: number; p95: number; p99: number; caughtUp: number; at: string }

export function Proof() {
  return (
    <main className="wrap grid gap-5 p-3.5 pb-16">
      <div className="flex items-center py-1"><Brand /></div>
      <div><h1 className="font-hand text-[34px] leading-tight">Don’t trust us. Test us.</h1><p className="mt-1 max-w-prose text-muted">Anyone can say their app is fast, fair and accurate. These buttons check it right now, on this live site, in your own browser. Bad results are shown too.</p></div>
      <FanTest /><Rebuild /><Honesty />
    </main>
  );
}

function FanTest() {
  const [lights, setLights] = useState<Light[]>(Array(FANS).fill('idle')), [left, setLeft] = useState(0), [result, setResult] = useState<Result | null>(null), [error, setError] = useState('');
  const sockets = useRef<(WebSocket | null)[]>([]);
  useEffect(() => () => sockets.current.forEach((s) => s?.close()), []);
  async function run() {
    setResult(null); setError(''); setLeft(SECONDS); track('proof_test');
    const logs: FanLog[] = Array.from({ length: FANS }, () => ({ seqs: [], slowest: 0 })), waits: number[] = [];
    const light = (i: number, l: Light) => setLights((x) => x.map((v, n) => (n === i ? l : v)));
    // Clocks differ between devices. The smallest gap seen is the best guess at the difference.
    let offset = Infinity;
    const { match } = await api<{ match: { lastSeq: number } }>('/api/matches/demo').catch((e) => { setError(e.message); setLeft(0); throw e; });
    const join = (i: number, since: number) => new Promise<void>((done, fail) => {
      const s = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
      sockets.current[i] = s;
      let replaying = 0;
      s.onmessage = (m) => {
        const e = JSON.parse(m.data);
        if (e.type === 'welcome') { replaying = e.replaying; offset = Math.min(offset, Date.now() - e.now); light(i, 'live'); done(); } else if (e.type === 'ball') {
          logs[i].seqs.push(e.seq);
          // A replayed ball is old on purpose, so only live ones count for speed.
          if (replaying > 0) replaying--; else { const w = Date.now() - e.ts; waits.push(w); logs[i].slowest = Math.max(logs[i].slowest, w); }
        }
      };
      s.onerror = () => fail(new Error('A connection was refused'));
    });
    try {
      await Promise.all(Array.from({ length: FANS }, (_, i) => join(i, match.lastSeq)));
      const started = Date.now(), tick = setInterval(() => setLeft(Math.max(1, SECONDS - Math.round((Date.now() - started) / 1000))), 500);
      const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
      await pause(5);
      const unlucky = [...Array(FANS).keys()].sort(() => Math.random() - 0.5).slice(0, CUT);
      unlucky.forEach((i) => { sockets.current[i]?.close(); light(i, 'cut'); });
      await pause(6);
      await Promise.all(unlucky.map((i) => join(i, logs[i].seqs.at(-1) ?? match.lastSeq)));
      await pause(SECONDS - 11);
      clearInterval(tick);
      sockets.current.forEach((s) => s?.close());
      const end = Math.max(...logs.map((l) => l.seqs.at(-1) ?? 0)) - 1;
      let missed = 0, repeated = 0, disorder = 0;
      for (const { seqs } of logs) {
        const got = new Set(seqs);
        for (let q = match.lastSeq + 1; q <= end; q++) if (!got.has(q)) missed++;
        repeated += seqs.length - got.size;
        disorder += seqs.filter((q, i) => i > 0 && q < seqs[i - 1]).length;
      }
      const speeds = waits.map((w) => Math.max(0, Math.round(w - offset))).sort((a, b) => a - b);
      setResult({ balls: logs.reduce((n, l) => n + l.seqs.length, 0), missed, repeated, disorder, slowest: speeds.at(-1) ?? 0, median: speeds[speeds.length >> 1] ?? 0, p95: speeds[Math.floor(speeds.length * 0.95)] ?? 0, p99: speeds[Math.floor(speeds.length * 0.99)] ?? 0, at: new Date().toLocaleString(), caughtUp: unlucky.length });
    } catch (e) { setError((e as Error).message); sockets.current.forEach((s) => s?.close()); }
    setLights(Array(FANS).fill('idle')); setLeft(0);
  }
  return (
    <section className="card"><h2>1. Can 50 fans watch without missing a ball?</h2>
      <p className="mt-1 text-[15px] text-muted">Opens {FANS} live connections, cuts {CUT} of them on purpose for 6 seconds, reconnects them, then counts every ball each one received.</p>
      <div className="my-4 grid max-w-md grid-cols-10 gap-2" role="img" aria-label={`${lights.filter((l) => l === 'live').length} fans connected, ${lights.filter((l) => l === 'cut').length} cut off`}>
        {lights.map((l, i) => <span key={i} className="aspect-square rounded-full border-2" style={{ background: l === 'live' ? 'var(--four)' : l === 'cut' ? 'var(--wicket)' : 'transparent', borderColor: l === 'idle' ? 'var(--control)' : 'transparent' }} />)}
      </div>
      <button className="btn" onClick={run} disabled={left > 0}>{left > 0 ? `Testing… ${left}s` : result ? 'Run it again' : 'Run the 50-fan test'}</button>
      <div aria-live="polite">
        {error && <p className="mt-3 font-bold text-danger">The test stopped: {error}</p>}
        {result && <><p className={`mt-4 text-lg font-extrabold ${result.missed + result.repeated + result.disorder === 0 ? 'text-four' : 'text-danger'}`}>{result.missed + result.repeated + result.disorder === 0 ? 'Perfect. Every fan got every ball, once, in order.' : 'Not perfect this time. The numbers are below.'}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">{([['Balls delivered', result.balls], ['Missed', result.missed], ['Repeated', result.repeated], ['Out of order', result.disorder], ['Typical delivery', `${result.median} ms`], ['95% within', `${result.p95} ms`], ['99% within', `${result.p99} ms`], ['Slowest delivery', `${result.slowest} ms`]] as const).map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="text-2xl font-extrabold">{v}</dd></div>)}</dl>
          <p className="mt-2 text-sm text-muted"><b>Live test</b> on {location.host}, {result.at}: {FANS} connections from this browser for {SECONDS} seconds, on the simulated demo match. {result.caughtUp} fans were cut off and caught up. Delivery time is from the ball being bowled to reaching this browser, corrected for clock differences, so treat it as close, not exact.</p></>}
      </div>
    </section>
  );
}

function Rebuild() {
  const [out, setOut] = useState<{ same: boolean; balls: number; mine: string; live: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function run() {
    setBusy(true); setError('');
    try {
      const { state } = await api<{ state: MatchState }>('/api/matches/demo');
      const { balls } = await api<{ balls: Ball[] }>(`/api/matches/demo/balls?since=${state.startSeq}`);
      const used = balls.filter((b) => b.seq <= state.seq), mine = replay(state.cycle, state.startSeq, state.maxOvers, used);
      const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
      const line = (s: MatchState) => { const x = scoreOf(currentInnings(s)); return `${x.runs}/${x.wickets} (${x.overs})`; };
      setOut({ same: JSON.stringify(sorted(mine)) === JSON.stringify(sorted(state)), balls: used.length, mine: line(mine), live: line(state) });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="card"><h2>2. Is the score right?</h2><p className="mb-4 mt-1 text-[15px] text-muted">Downloads every ball of this match, adds up the whole scorecard again in your browser, and compares every figure with the server’s.</p>
      <button className="btn" onClick={run} disabled={busy}>{busy ? 'Counting…' : 'Rebuild the scorecard'}</button>
      <div aria-live="polite">{error && <p className="mt-3 font-bold text-danger">{error}</p>}{out && <p className="mt-4"><b className={`text-lg ${out.same ? 'text-four' : 'text-danger'}`}>{out.same ? 'Every figure matches.' : 'They don’t match!'}</b><br />Rebuilt from {out.balls} balls: <b>{out.mine}</b>. Server says: <b>{out.live}</b>.</p>}</div>
    </section>
  );
}

interface Stats { ai: 'on' | 'off' | 'paused'; redis: boolean; uptimeSeconds: number; lastSeq: number; viewers: number; counters: Record<string, number>; filter: { abuse: number; abuseBlocked: number; fine: number; fineBlocked: number } }
function Honesty() {
  const [s, setS] = useState<Stats | null>(null), [error, setError] = useState('');
  useEffect(() => { const load = () => api<Stats>('/api/proof').then(setS, (e) => setError(e.message)); void load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, []);
  const n = (k: string) => (s?.counters[k] ?? 0).toLocaleString('en-IN');
  const rows = s && [
    ['Balls bowled since launch', s.lastSeq.toLocaleString('en-IN')], ['AI lines published after passing the fact check', n('commentary_ai')], ['Balls given an earlier AI line, checked again for the new ball', n('commentary_reused')], ['AI lines thrown away for a wrong number, name or event', n('commentary_rejected')],
    ['Balls that kept our built-in line because the AI was late or down', n('commentary_failed')], ['Questions answered from the scorebook', n('ask_answered')], ['Questions refused because the scorebook can’t know', n('ask_refused')], ['AI answers replaced because a number was wrong', n('ask_corrected')],
    ['Chat messages allowed', n('chat_allowed')], ['Chat messages blocked', n('chat_blocked')],
  ];
  return (
    <><section className="card"><h2>3. Is the AI honest?</h2><p className="mb-3 mt-1 text-[15px] text-muted">Code works out every number. The AI only chooses words, and code checks those words before you see them. These totals are live.</p>
      {error && !s && <p className="font-bold text-danger">{error}</p>}{!s && !error && <div className="bone h-48" />}
      {s && <><p className="mb-2 text-[15px]">AI right now: <b>{s.ai === 'on' ? 'on' : s.ai === 'paused' ? 'resting after errors, built-in wording is used' : 'off, built-in wording is used'}</b></p>
        <dl>{rows!.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2 text-[15px]"><dt>{k}</dt><dd className="font-extrabold">{v}</dd></div>)}</dl>
        <p className="mt-3 text-[15px]"><b>Chat filter, word rules alone:</b> blocks {s.filter.abuseBlocked} of {s.filter.abuse} abusive test phrases and wrongly blocks {s.filter.fineBlocked} of {s.filter.fine} normal cricket phrases. <span className="text-muted">We tuned the rules on these, so real chat is harder: new insults without swear words mostly get past them. So the AI reads every message too. When it can’t, a small model of our own does: on 60 new insults, the rules and that model caught 39, and wrongly blocked 1 of 60 normal messages.</span></p></>}
    </section>
    <section className="card"><h2>4. What happens on real phones?</h2><p className="mb-3 mt-1 text-[15px] text-muted">Every browser tells us when it catches up after losing signal, and when the app crashes. We never send a name, email or message. These reports need no login, so they are a hint about real phones, not proof.</p>
      {s && <dl>{[['Catch-ups finished within 3 seconds', n('sync_ok')], ['Catch-ups that took longer', n('sync_slow')], ['Times a phone had to load the match again from the start', n('sync_rebuilt')], ['App crashes reported', n('crash')]].map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2 text-[15px]"><dt>{k}</dt><dd className="font-extrabold">{v}</dd></div>)}</dl>}
    </section></>
  );
}
