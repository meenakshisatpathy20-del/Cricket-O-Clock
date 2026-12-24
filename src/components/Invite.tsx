'use client';
import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { track } from './Analytics.tsx';

/** Shares a link that opens this stand, so friends can sit and score together. */
export function Invite({ stand }: { stand: string }) {
  const [note, setNote] = useState('');
  async function invite() {
    const url = `${location.origin}${location.pathname}?stand=${stand}`, text = `Sit with me in Stand ${stand}. Our points count together.`;
    track('invite');
    try {
      if (navigator.share) await navigator.share({ title: 'Cricket O’Clock', text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setNote('Link copied. Send it to a friend.'); track('copy_link'); }
    } catch (err) { if ((err as Error).name !== 'AbortError') setNote(`Copy this link: ${url}`); }
  }
  return <div className="mt-3"><button className="chip" onClick={invite}><Share2 size={18} aria-hidden />Invite friends to Stand {stand}</button><p role="status" className="break-words text-sm font-bold">{note}</p></div>;
}
