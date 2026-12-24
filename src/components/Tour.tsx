'use client';
// Three things to try in the first minute, for someone who has just opened the link.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { track } from './Analytics.tsx';

const KEY = 'coc:tour';
export function useTour() {
  const [open, setOpen] = useState(false);
  useEffect(() => { try { setOpen(localStorage.getItem(KEY) !== 'done'); } catch { setOpen(true); } }, []);
  const show = (on: boolean) => { setOpen(on); try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'done'); } catch { /* shows again next time */ } };
  return { open, show };
}

export function Tour({ canPlay, canCut, onPlay, onCut, onClose }: { canPlay: boolean; canCut: boolean; onPlay: () => void; onCut: () => void; onClose: () => void }) {
  const box = 'grid min-h-[68px] content-center rounded-xl border border-control bg-raised px-1.5 py-2 text-center text-sm font-bold leading-tight disabled:opacity-55', sub = 'mt-0.5 block text-xs font-normal text-muted';
  const go = (what: string, fn: () => void) => () => { track('tour', { step: what }); fn(); };
  return (
    <section className="px-3.5 pb-3 pt-2" aria-labelledby="tour-title">
      <div className="flex items-center justify-between"><h2 id="tour-title" className="!text-base">New here? Try these three</h2><button className="-mr-2 grid size-11 place-items-center" onClick={onClose} aria-label="Hide the tour"><X size={18} aria-hidden /></button></div>
      <div className="grid grid-cols-3 gap-2">
        <button className={box} disabled={!canPlay} onClick={go('play', onPlay)}><span>Play this ball<span className={sub}>You bat</span></span></button>
        <button className={box} disabled={!canCut} onClick={go('plug', onCut)}><span>Pull the plug<span className={sub}>It catches up</span></span></button>
        <Link className={box} href="/proof" onClick={go('proof', () => {})}><span>See the proof<span className={sub}>Test our claims</span></span></Link>
      </div>
    </section>
  );
}
