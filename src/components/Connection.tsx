'use client';
// What is on this phone, what is waiting to be sent, and how the last catch-up went.
import { X } from 'lucide-react';
import type { View } from '../lib/feed.ts';
import { plural, seconds } from '../lib/format.ts';
import { discard, isExpired, useOutbox } from '../lib/outbox.ts';
import { Dialog } from './Dialogs.tsx';

export function Connection({ open, view, label, onClose }: { open: boolean; view: View; label: string; onClose: () => void }) {
  const waiting = useOutbox(), { state, balls } = view;
  const mine = balls.filter((b) => b.cycle === state?.cycle), gaps = balls.filter((b, i) => i > 0 && b.seq !== balls[i - 1].seq + 1).length;
  const live = view.status === 'live';
  const rows: [string, string][] = [
    ['Where balls come from', 'Our simulator, not a real match'], ['Last ball bowled', balls.length ? new Date(balls.at(-1)!.ts).toLocaleTimeString() : 'None yet'],
    ['Connection', live && view.slow ? `${label}, checked every 2 seconds` : label], ['Last ball on this phone', balls.length ? `#${balls.at(-1)!.seq}` : 'None yet'],
    ['This match', `${plural(mine.length, 'ball')} saved, ${gaps ? `${gaps} missing` : 'none missing'}`],
    ['Last catch-up', view.caughtUp ? `${plural(view.caughtUp.balls, 'ball')} in ${seconds(view.caughtUp.ms)}` : 'Not needed yet'],
  ];
  return (
    <Dialog open={open} title="Your connection" onClose={onClose}>
      <dl className="grid gap-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-line pb-2"><dt className="text-muted">{k}</dt><dd className="text-right font-bold">{v}</dd></div>)}</dl>
      <h3 className="mt-4 font-bold">Waiting to send: {waiting.filter((i) => !isExpired(i)).length}</h3>
      {waiting.length > 0 && <ul className="mt-1">{waiting.map((i) => <li key={i.id} className="flex items-center justify-between gap-2"><span className="min-w-0 truncate">{isExpired(i) && <b className="text-danger">Expired (not sent) </b>}{i.kind === 'chat' ? `Chat: ${i.text}` : `Over ${i.over}: ${i.bucket.replace('-', '–')} runs`}</span><button className="grid size-11 flex-none place-items-center" onClick={() => discard(i.id)} aria-label={`Don’t send ${i.kind === 'chat' ? i.text : `the prediction for over ${i.over}`}`}><X size={18} aria-hidden /></button></li>)}</ul>}
      <p className="mt-3 text-[15px]">{live ? 'All good. If you lose signal, keep going:' : 'You can still use'} the scorecard, stadium, Play this ball, If only and Ask {live ? 'work without it.' : 'right now.'} Chat and predictions wait here until you’re back.</p>
    </Dialog>
  );
}
