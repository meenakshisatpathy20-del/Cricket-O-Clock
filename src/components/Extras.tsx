'use client';
// Match my TV, Radio mode, wicket alerts and "pull the plug".
import { useEffect, useRef, useState } from 'react';
import { Bell, PlugZap, Radio, Tv } from 'lucide-react';
import type { MatchFeed, View } from '../lib/feed.ts';
import { api } from '../lib/api.ts';
import { Dialog } from './Dialogs.tsx';
import { track } from './Analytics.tsx';

export function Extras({ feed, view, delay, setDelay }: { feed: MatchFeed; view: View; delay: number; setDelay: (s: number) => void }) {
  const [tv, setTv] = useState(false), [note, setNote] = useState('');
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
        <button className="chip" aria-pressed={delay > 0} onClick={() => setTv(true)}><Tv size={18} aria-hidden />{delay ? `${delay}s behind, no spoilers` : 'Match my TV'}</button>
        <button className="chip" aria-pressed={radio} onClick={toggleRadio}><Radio size={18} aria-hidden />Radio</button>
        <button className="chip" aria-pressed={alerts.on} onClick={alerts.toggle}><Bell size={18} aria-hidden />Wicket alerts</button>
        <button className="chip" onClick={() => feed.unplug(10)} disabled={view.status !== 'live'}><PlugZap size={18} aria-hidden />Pull the plug</button>
      </div>
      <p role="status" className="text-sm font-bold">{note && <span className="mt-2 block">{note}</span>}</p>
      <Dialog open={tv} title="Match my TV" onClose={() => setTv(false)}>
        <p>Streams run behind live, so scores can spoil the big moment. Hold everything here back until your TV catches up.</p>
        <p className="mt-4 text-center font-hand text-4xl">{delay ? `${delay} seconds` : 'Live'}</p>
        <input type="range" min={0} max={90} step={5} value={delay} onChange={(e) => { setDelay(Number(e.target.value)); track('tv_sync'); }} className="mt-2 h-11 w-full accent-[var(--six)]" aria-label="Seconds to hold back" />
        <div className="flex justify-between text-sm text-muted"><span>Live</span><span>90s</span></div>
        <p className="mt-3 text-sm text-muted">Tip: if a wicket shows here first, add more. chat, Ranks and Ask are held back too.</p>
        <p className="mt-2 text-sm font-bold">{alerts.on ? 'Your wicket alerts are on, and they arrive live. Turn them off to avoid spoilers.' : 'Wicket alerts always arrive live, so keep them off while you match your TV.'}</p>
        <button className="btn mt-4 w-full" onClick={() => setTv(false)}>Done</button>
      </Dialog>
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
