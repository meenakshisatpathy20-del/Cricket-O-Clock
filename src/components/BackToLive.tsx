'use client';
// The match never stops while a fan plays. This shows what they are missing and takes them back.
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { Ball } from '../shared/types.ts';
import { plural } from '../lib/format.ts';

export function BackToLive({ balls, ready, onClose }: { balls: Ball[]; ready: boolean; onClose: () => void }) {
  // A shared link can open this while an old saved copy is still catching up, so counting starts once we are up to date.
  const newest = balls.at(-1)?.seq ?? 0, [from, setFrom] = useState(ready ? newest : 0);
  useEffect(() => { if (!from && ready && newest) setFrom(newest); }, [from, ready, newest]);
  const missed = from ? balls.filter((b) => b.seq > from) : [], big = missed.findLast((b) => b.isWicket || b.runs >= 4);
  const what = big && (big.isWicket ? 'WICKET!' : big.runs === 6 ? 'SIX!' : 'FOUR!');
  return (
    <div className="sticky top-0 z-10 mb-3">
      <button className="flex min-h-11 w-full items-center gap-2 rounded-full border border-control bg-raised px-3 text-sm font-bold" onClick={onClose}>
        <ArrowLeft size={18} aria-hidden /><span>Back to live</span>
        <span className="ml-auto flex items-center gap-2">
          <span role="status">{what && <span key={big.seq} className={`rounded-full px-2 py-1 ${big.isWicket ? 'bg-wicket' : big.runs === 6 ? 'bg-six' : 'bg-four'} text-on-accent`}>{what}</span>}</span>
          <span className="text-muted">{missed.length ? plural(missed.length, 'new ball') : 'Up to date'}</span>
        </span>
      </button>
    </div>
  );
}
