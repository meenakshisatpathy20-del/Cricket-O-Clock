'use client';
// Google Analytics loads only if an ID is configured AND the visitor agrees. Without an ID nothing is shown or sent.
import { useEffect, useState } from 'react';
const ID = process.env.NEXT_PUBLIC_GA_ID;

export function track(event: 'signup' | 'predict' | 'ask' | 'chat' | 'proof_test' | 'tv_sync' | 'take_seat' | 'play_ball' | 'invite' | 'radio', data: Record<string, string | number> = {}) {
  (window as any).gtag?.('event', event, data);
}
export function Analytics() {
  const [choice, setChoice] = useState<string | null>('unknown');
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
