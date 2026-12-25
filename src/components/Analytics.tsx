'use client';
// Google Analytics loads only if an ID is configured AND the visitor agrees. Without an ID nothing is shown or sent.
import { useEffect, useState } from 'react';
import { watchForCrashes } from '../lib/report.ts';
const ID = process.env.NEXT_PUBLIC_GA_ID;

export function track(event: 'signup' | 'predict' | 'ask' | 'chat' | 'proof_test' | 'tv_sync' | 'take_seat' | 'play_ball' | 'invite' | 'player_vote' | 'nav_click' | 'filter_commentary' | 'copy_link' | 'scroll_depth' | 'tour' | 'share_shot' | 'radio', data: Record<string, string | number> = {}) {
  (window as any).gtag?.('event', event, data);
}
/** Navigation clicks and how far down a page people read. One listener each, so no other component has to know. */
function watchBrowsing() {
  let page = '', deepest = 0;
  const onClick = (e: MouseEvent) => { const el = (e.target as Element).closest?.('nav button, footer a'); if (el) track('nav_click', { label: el.textContent!.trim() }); };
  const onScroll = () => {
    if (page !== location.pathname) { page = location.pathname; deepest = 0; }
    const room = document.documentElement.scrollHeight - innerHeight, percent = room > 0 ? (scrollY / room) * 100 : 0;
    for (const mark of [25, 50, 75, 100]) if (percent >= mark - 0.5 && deepest < mark) { deepest = mark; track('scroll_depth', { percent: mark }); }
  };
  addEventListener('click', onClick); addEventListener('scroll', onScroll, { passive: true });
  return () => { removeEventListener('click', onClick); removeEventListener('scroll', onScroll); };
}
export function Analytics() {
  const [choice, setChoice] = useState<string | null>('unknown');
  useEffect(watchForCrashes, []);
  useEffect(watchBrowsing, []);
  useEffect(() => { setChoice(localStorage.getItem('coc:analytics')); }, []);
  useEffect(() => {
    if (!ID || choice !== 'yes') return;
    const w = window as any;
    w.dataLayer = w.dataLayer ?? [];
    w.gtag = function gtag() { w.dataLayer.push(arguments); };
    w.gtag('js', new Date()); w.gtag('config', ID);
    const s = document.createElement('script'); s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`; document.head.append(s);
  }, [choice]);
  if (!ID || choice !== null) return null;
  const pick = (v: string) => { localStorage.setItem('coc:analytics', v); setChoice(v); };
  return (
    <section aria-label="Privacy choice" className="card fixed inset-x-3 bottom-20 z-20 mx-auto max-w-md">
      <p className="text-[15px]">May we count visits to improve the app? We never send your name, email or messages.</p>
      <div className="mt-3 flex gap-2"><button className="btn" onClick={() => pick('yes')}>Allow</button><button className="chip" onClick={() => pick('no')}>No thanks</button></div>
    </section>
  );
}
