'use client';
import { useMemo, useState } from 'react';
import type { Ball, InningsSummary } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { track } from './Analytics.tsx';
import { ballName, kind, mark } from '../lib/format.ts';

const FILTERS = ['All', 'This over', 'Boundaries', 'Wickets', 'All runs', 'Milestones'] as const;

/** Balls that took a batter to 50 or 100, or a team past another 50. */
function milestones(balls: Ball[]): Map<number, string> {
  const found = new Map<number, string>(), runs = new Map<string, number>();
  for (const b of balls) {
    const who = `${b.cycle}-${b.innings}-${b.batter}`, before = runs.get(who) ?? 0, after = before + b.runs;
    runs.set(who, after);
    for (const n of [100, 50]) if (before < n && after >= n) { found.set(b.seq, `${b.batter} reaches ${n}!`); break; }
    const team = Math.floor(b.score.runs / 50);
    if (!found.has(b.seq) && team > Math.floor((b.score.runs - b.totalRuns) / 50)) found.set(b.seq, `${team * 50} up for the team.`);
  }
  return found;
}

/** Small label that says how a line was checked. */
export function Checked({ bad = false, children }: { bad?: boolean; children: React.ReactNode }) {
  return <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-xs font-bold ${bad ? 'border-danger text-danger' : 'border-control text-muted'}`}>{bad ? '✕' : '✓'} {children}</span>;
}

export function Feed({ balls, blocked, summaries, cycle, onReplay, onIfOnly }: { balls: Ball[]; blocked: number[]; summaries: InningsSummary[]; cycle: number; onReplay: (b: Ball) => void; onIfOnly: (b: Ball) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [only, setOnly] = useState<{ title: string; seqs: number[] } | null>(null);
  const [count, setCount] = useState(20);
  const special = useMemo(() => milestones(balls), [balls]);
  const last = balls.at(-1);
  const fits: Record<(typeof FILTERS)[number], (b: Ball) => boolean> = {
    All: () => true, 'This over': (b) => b.cycle === last?.cycle && b.innings === last.innings && b.over === last.over,
    Boundaries: (b) => b.runs === 4 || b.runs === 6, Wickets: (b) => b.isWicket, 'All runs': (b) => b.totalRuns > 0, Milestones: (b) => special.has(b.seq),
  };
  const shown = balls.filter((b) => (only ? only.seqs.includes(b.seq) : fits[filter](b))).reverse();
  return (
    <div>
      {summaries.slice(0, 1).map((s) => (
        <section key={`${s.cycle}-${s.innings}`} className="card mt-3.5" aria-label="Innings summary">
          <p className="text-[13px] font-bold text-muted">{s.cycle === cycle ? `Innings ${s.innings}` : `Last match, ${TEAMS[s.team].name}’s innings`} in three moments{s.source === 'ai' ? ' · worded by AI, numbers from the scorebook' : ''}</p>
          <h2 className="mt-1">{s.headline}</h2>
          <ol className="mt-1">{s.highlights.map((h, i) => <li key={i}><button disabled={!h.seqs.some((q) => balls.some((b) => b.seq === q))} className="flex min-h-11 w-full items-center gap-3 py-1.5 text-left" onClick={() => setOnly({ title: h.text, seqs: h.seqs })}><span className="w-3 shrink-0 font-hand text-xl text-six">{i + 1}</span><span className="underline decoration-control underline-offset-4">{h.text}</span></button></li>)}</ol>
        </section>
      ))}
      <div className="scroller !my-2.5" role="group" aria-label="Filter commentary">
        {only ? <button className="chip" aria-pressed="true" onClick={() => setOnly(null)}>✕ Show every ball again</button> : FILTERS.map((f) => <button key={f} className="chip" aria-pressed={f === filter} onClick={() => { setFilter(f); setCount(20); track('filter_commentary', { filter: f }); }}>{f}</button>)}
      </div>
      {only && <p className="mb-2 text-[15px] font-bold">The {only.seqs.length} balls behind “{only.title}”</p>}
      {shown.length === 0 ? <p className="py-6 text-muted">{filter === 'All' ? 'Waiting for the first ball. It’s on its way.' : 'None yet in this match. Stay tuned.'}</p> : (
        <ol className="feed">
          {shown.slice(0, count).map((b) => (
            <li key={b.seq} className={kind(b)}>
              <button onClick={() => onReplay(b)} title="Watch the sketch again">
                <span className="text-[15px] text-muted">{ballName(b)}</span><span className={`ball justify-self-start ${kind(b)}`}>{mark(b)}</span>
                <span><p>{b.commentary}</p>{special.has(b.seq) && <span className="text-sm font-bold text-six">★ {special.get(b.seq)}</span>}{(blocked.includes(b.seq) || (b.commentarySource && b.commentarySource !== 'template')) && <span className="block">{blocked.includes(b.seq) ? <Checked bad>Hallucination blocked, safe line used</Checked> : <Checked>{b.commentarySource === 'ai' ? 'Verified by scorebook' : 'Verified · AI library'}</Checked>}</span>}</span>
              </button>
              <button className="if-only" onClick={() => onIfOnly(b)} aria-label={`If only: change ball ${ballName(b)}`}>If only…</button>
            </li>
          ))}
        </ol>
      )}
      {shown.length > count && <button className="chip mt-3" onClick={() => setCount(count + 40)}>Show older balls</button>}
    </div>
  );
}
