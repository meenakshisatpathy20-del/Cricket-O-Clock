'use client';
// The bar with Match my TV and "pull the plug", then Radio mode and wicket alerts.
import { useEffect, useRef, useState } from 'react';
import { Bell, PlugZap, Radio, Tv } from 'lucide-react';
import type { MatchFeed, View } from '../lib/feed.ts';
import { api } from '../lib/api.ts';
import type { Flushed } from '../lib/outbox.ts';
import { track } from './Analytics.tsx';

/** Always in reach, on every tab: the two things that are hard to try by accident. */
export function TopBar({ feed, view, delay, setDelay, waiting, sent }: { feed: MatchFeed; view: View; delay: number; setDelay: (s: number) => void; waiting: number; sent: Flushed | null }) {
  const [now, setNow] = useState(0), back = view.plugBack, left = back ? Math.max(0, Math.ceil((back - Math.max(now, back - 10_000)) / 1000)) : 0;
  useEffect(() => { if (!back) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [back]);
  const badge = 'inline-flex min-h-7 items-center rounded-full border px-2.5 text-[13px] font-bold';
  return (
    <div className="px-3.5 pb-2">
      <div className="flex items-center gap-2.5" role="group" aria-label="Connection and TV delay">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-bold"><Tv size={18} aria-hidden className="flex-none max-[480px]:hidden" /><span className="min-[481px]:whitespace-nowrap max-[480px]:w-12 leading-tight">Match my TV</span>
          <input type="range" min={0} max={90} step={5} value={delay} onChange={(e) => setDelay(Number(e.target.value))} onPointerUp={() => track('tv_sync')} className="h-11 w-0 min-w-0 max-w-72 flex-1 accent-[var(--six)]" aria-valuetext={delay ? `${delay} seconds behind` : 'Live'} /><span className="w-7 text-right" aria-hidden>{delay ? `${delay}s` : 'Off'}</span></label>
        <button className="chip flex-none !px-2.5" onClick={() => feed.unplug(10)} disabled={view.status !== 'live'}><PlugZap size={18} aria-hidden />{left ? `Back in ${left}s` : 'Pull the plug'}</button>
      </div>
      {delay > 0 && <p className="pb-1 text-[13px] text-muted">Score, chat, ranks and Ask are held back {delay}s to match your stream. Wicket alerts still arrive live.</p>}
      <p role="status" className="flex flex-wrap gap-2">{waiting > 0 && <span className={`${badge} border-control`}>{waiting} waiting to send</span>}{sent && sent.accepted > 0 && <span className={`${badge} border-four text-four`}>✓ {sent.accepted} accepted by the server</span>}{sent && sent.refused > 0 && <span className={`${badge} border-danger text-danger`}>✕ {sent.refused} refused by the server</span>}</p>
    </div>
  );
}

export function Extras({ feed, view }: { feed: MatchFeed; view: View }) {
  const [note, setNote] = useState('');
  const [radio, setRadio] = useState(false);
  useRadio(view, radio);
  const alerts = useAlerts(feed.matchId, setNote);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 7000); return () => clearTimeout(t); }, [note]);
  function toggleRadio() {
    if (!('speechSynthesis' in window)) return setNote('This browser can’t speak. Try Chrome, Edge or Safari.');
    // iPhones allow speech only if it starts with a tap, so say something now.
    speechSynthesis.cancel();
    if (!radio) { speechSynthesis.speak(new SpeechSynthesisUtterance('Radio on. Settle in.')); track('radio'); }
    setRadio(!radio);
  }
  return (
    <div className="px-3.5 pt-3">
      <div className="scroller min-[900px]:flex-wrap" role="group" aria-label="Match options">
        <button className="chip" aria-pressed={radio} onClick={toggleRadio}><Radio size={18} aria-hidden />Radio</button>
        <button className="chip" aria-pressed={alerts.on} onClick={alerts.toggle}><Bell size={18} aria-hidden />Wicket alerts</button>
      </div>
      <p role="status" className="text-sm font-bold">{note && <span className="mt-2 block">{note}</span>}</p>
    </div>
  );
}

/** Reads each ball aloud. Useful on the bus, in the kitchen, or if you can't see the screen. */
function useRadio(view: View, on: boolean) {
  const latest = useRef(view);
  latest.current = view;
  useEffect(() => {
    if (!on) return;
    const ball = latest.current.balls.at(-1);
    if (!ball) return;
    // Give the AI line a moment to arrive, then speak whichever wording we have.
    const t = setTimeout(() => {
      const b = latest.current.balls.find((x) => x.seq === ball.seq) ?? ball;
      // A big moment interrupts; otherwise skip a ball rather than fall behind the match.
      if (b.isWicket || b.runs >= 4) speechSynthesis.cancel(); else if (speechSynthesis.speaking) return;
      const end = b.isWicket || b.ballInOver === 6 ? ` ${b.score.runs} for ${b.score.wickets}.` : '';
      const u = new SpeechSynthesisUtterance(`${b.commentary ?? ''}${end}`);
      u.lang = 'en-IN'; u.rate = 1.15;
      speechSynthesis.speak(u);
    }, 900);
    return () => clearTimeout(t);
  }, [on, view.fresh]);
  useEffect(() => () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); }, []);
}

function useAlerts(matchId: string, say: (s: string) => void) {
  const [on, setOn] = useState(false);
  async function toggle() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return say(/iPhone|iPad/.test(navigator.userAgent) ? 'On iPhone, add this page to your Home Screen first, then turn on alerts.' : 'This browser doesn’t support alerts.');
    try {
      const worker = await navigator.serviceWorker.ready, old = await worker.pushManager.getSubscription();
      if (on) { if (old) { await api('/api/push/remove', { endpoint: old.endpoint }); await old.unsubscribe(); } setOn(false); return say('Wicket alerts are off.'); }
      if ((await Notification.requestPermission()) !== 'granted') return say('Alerts are blocked. You can allow them in your browser settings.');
      const { key } = await api<{ key: string }>('/api/push/key');
      const sub = old ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const { endpoint, keys } = sub.toJSON();
      await api(`/api/matches/${matchId}/push`, { endpoint, keys });
      setOn(true); say('Done! We’ll alert you to every wicket until this match ends.');
    } catch { say('Alerts could not be turned on. Please try again.'); }
  }
  return { on, toggle };
}
