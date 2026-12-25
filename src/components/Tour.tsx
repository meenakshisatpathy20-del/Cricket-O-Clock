'use client';
// Five things to try in two minutes, for a judge or anyone else who has just opened the link.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { track } from './Analytics.tsx';

const KEY = 'coc:tour';
export function Tour({ canPlay, canCut, onPredict, onPlay, onCut, onTrick }: { canPlay: boolean; canCut: boolean; onPredict: () => void; onPlay: () => void; onCut: () => void; onTrick: () => void }) {
  const [open, setOpen] = useState(true), [done, setDone] = useState<string[]>([]);
  useEffect(() => { try { setOpen(localStorage.getItem(KEY) !== 'done'); } catch { /* starts open */ } }, []);
  const toggle = () => { setOpen(!open); try { if (open) localStorage.setItem(KEY, 'done'); else localStorage.removeItem(KEY); } catch { /* opens again next time */ } };
  const box = 'grid min-h-[60px] content-center rounded-xl border border-control px-0.5 py-1.5 text-center text-xs min-[420px]:text-[13px] font-bold leading-tight disabled:opacity-55';
  const go = (what: string, fn: () => void) => () => { track('tour', { step: what }); setDone((d) => [...d, what]); fn(); };
  const name = (n: number, what: string, text: string) => <><span className="text-xs text-muted">{done.includes(what) ? <>✓<span className="sr-only"> done</span></> : n}</span>{text}</>;
  return (
    <section className="px-3.5 pb-2" aria-labelledby="tour-title">
      <h2 id="tour-title" className="!text-[15px]"><button className="flex min-h-11 w-full items-center justify-between gap-2 text-left" aria-expanded={open} aria-controls="tour-steps" onClick={toggle}>Judge tour: 5 taps, 2 minutes<ChevronDown size={18} aria-hidden className={open ? 'rotate-180' : ''} /></button></h2>
      <div id="tour-steps" hidden={!open} className={open ? 'grid grid-cols-5 gap-1.5' : ''}>
        <button className={box} onClick={go('predict', onPredict)}>{name(1, 'predict', 'Predict an over')}</button>
        <button className={box} disabled={!canCut} onClick={go('plug', onCut)}>{name(2, 'plug', 'Pull the plug')}</button>
        <button className={box} disabled={!canPlay} onClick={go('play', onPlay)}>{name(3, 'play', 'Play this ball')}</button>
        <button className={box} onClick={go('trick', onTrick)}>{name(4, 'trick', 'Trick the AI')}</button>
        <Link className={box} href="/proof" onClick={go('proof', () => {})}>{name(5, 'proof', 'See the proof')}</Link>
      </div>
      {open && <p className="mt-2 text-[13px] leading-5 text-muted">Simulated match, invented players. <b>Pull the plug</b> cuts your signal for 10 seconds, then shows what you missed. <b>Match my TV</b> delays the score to suit a slow stream.</p>}
    </section>
  );
}
