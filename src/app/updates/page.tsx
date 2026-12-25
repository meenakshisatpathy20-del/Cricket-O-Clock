import type { Metadata } from 'next';
import { Brand } from '../../components/Brand.tsx';
export const metadata: Metadata = { title: 'What’s new', description: 'Release notes for Cricket O’Clock.' };
const NOTES = [
  { version: '1.0', date: '24 December 2026', title: 'First ball', groups: [
    ['New', ['A two-minute judge tour at the top of every tab', 'Match my TV and Pull the plug on every tab', 'Labels that show when a line was checked, and when an AI line was blocked', 'Challenge a friend to the exact ball you faced', 'Trick questions in Ask, and a stamp when it refuses', 'Stands roar when their fans call an over exactly', 'Clearly marked bots keep a quiet ground company', 'Vote for the player of the match, win badges and wear your own shirt', 'Keep going offline: predict, chat, ask and play, and it is sent when you return', 'Battle of the stands: sit with friends and score together', 'Play this ball: face the real delivery and see how your shot would have changed the match', 'Take a free virtual seat and watch from there, next to other fans', 'If only: change any ball and replay the match a thousand times', 'An always-live match with ball-by-ball commentary, scorecard and charts', 'Predict the runs in the next over, with a receipt that proves it was fair', 'Fan chat with moderation, and Ask the match by text or voice', 'Match my TV: hold the feed back so the score never spoils your stream', 'Radio mode reads every ball aloud', 'Wicket alerts, and a scorecard that opens without internet', 'A Proof page where anyone can test our claims']],
    ['Fixed while building', ['Win chance was too confident. It is now fitted to thousands of simulated matches', 'An invented milestone could slip past the AI fact check. It can’t now', 'Matching your TV now holds back chat, results and Ask too, even after a reload', 'Chat opens at the newest message']],
  ] },
] as const;
export default function Updates() {
  return <main className="wrap grid gap-6 p-3.5 pb-16"><div className="flex items-center py-1"><Brand /></div><h1 className="font-hand text-[34px]">What’s new</h1>
    {NOTES.map((n) => <article key={n.version} className="card max-w-2xl"><p className="text-sm text-muted">December 2026 · version {n.version} · {n.date}</p><h2 className="!text-xl">{n.title}</h2>{n.groups.map(([t, items]) => <div key={t} className="mt-3"><h3 className="font-bold">{t}</h3><ul className="mt-1 list-disc pl-5">{items.map((i) => <li key={i} className="py-0.5">{i}</li>)}</ul></div>)}</article>)}</main>;
}
