'use client';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChartNoAxesColumn, CircleUserRound, Contrast, MessageCircle, MessageCircleQuestion, ScrollText } from 'lucide-react';
import type { Ball, MatchState } from '../shared/types.ts';
import { FIXTURES, TEAMS } from '../shared/teams.ts';
import { currentInnings } from '../engine/rules.ts';
import { TIMING } from '../engine/ifonly.ts';
import { mostVoted } from '../engine/impact.ts';
import { matchPulse } from '../engine/insight.ts';
import { MatchFeed, type View } from '../lib/feed.ts';
import { Sketch } from '../lib/sketch.ts';
import { api, useSession } from '../lib/api.ts';
import { plural, seconds } from '../lib/format.ts';
import { type Flushed, flush, isExpired, useOutbox } from '../lib/outbox.ts';
import { STANDS } from '../shared/seats.ts';
import { Brand, Flag } from './Brand.tsx';
import { AdminBar, AuthDialog } from './Dialogs.tsx';
import { Extras, TopBar } from './Extras.tsx';
import { Feed } from './Feed.tsx';
import { Predict } from './Predict.tsx';
import { LastBalls, Pulse, Scoreboard } from './Scoreboard.tsx';
import { Scorecard } from './Scorecard.tsx';
import { Connection } from './Connection.tsx';
import { IfOnly } from './IfOnly.tsx';
import { type Challenge, PlayBall } from './PlayBall.tsx';
import { FansPlayer } from './FansPlayer.tsx';
import { PlayerCard, type Card } from './PlayerCard.tsx';
import { MySeat } from './MySeat.tsx';
import { Tour } from './Tour.tsx';
import { Stadium } from './Stadium.tsx';
import { Ask, Chat, Ranks } from './Social.tsx';

const BallIcon = ({ size }: { size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8 4.5q4 7.5 0 15M16 4.5q-4 7.5 0 15" /></svg>;
const TABS = [['Live', BallIcon], ['Card', ScrollText], ['Chat', MessageCircle], ['Ask', MessageCircleQuestion], ['Ranks', ChartNoAxesColumn]] as const;
const SCENES = [['pitch', 'Pitch side'], ['stadium', 'Stadium'], ['seat', 'My seat']] as const;
type Scene = (typeof SCENES)[number][0];
type Tab = (typeof TABS)[number][0];
const STATUS: Record<View['status'], string> = { loading: 'Connecting', live: 'Live', syncing: 'Catching up', reconnecting: 'No signal', offline: 'Offline', error: 'Not found' };

const tabIn = (hash: string): Tab => TABS.find(([t]) => `#${t.toLowerCase()}` === hash)?.[0] ?? 'Live';

export function MatchCentre({ matchId, early }: { matchId: string; early: MatchState | null }) {
  const feed = useMemo(() => new MatchFeed(matchId), [matchId]);
  const view = useSyncExternalStore(feed.subscribe, feed.snapshot, feed.snapshot);
  const session = useSession();
  const [tab, setTab] = useState<Tab>('Live'), [login, setLogin] = useState(false), [account, setAccount] = useState(false), [delay, setDelay] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null), sketch = useRef<Sketch | null>(null);
  const top = useRef<HTMLDivElement>(null), extras = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null), [trick, setTrick] = useState(false), [glow, setGlow] = useState(false);
  const { state, balls, status } = view, last = balls.at(-1), inn = state && currentInnings(state);
  const [news, setNews] = useState(''), [scene, setScene] = useState<Scene>('pitch'), [stand, setStand] = useState('A'), [batting, setBatting] = useState<Ball | null>(null), [changed, setChanged] = useState<Ball | null>(null);

  // A TV delay is remembered for this tab, and is set before connecting, so reloading the page spoils nothing.
  useEffect(() => { try { feed.delay = Number(sessionStorage.getItem('coc:delay')) || 0; } catch { /* starts live */ } setDelay(feed.delay); feed.start(); return () => feed.stop(); }, [feed]);
  const changeDelay = (s: number) => { feed.delay = s; setDelay(s); try { sessionStorage.setItem('coc:delay', String(s)); } catch { /* fine */ } };
  useEffect(() => { if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {}); }, []);
  const ready = Boolean(state);
  useEffect(() => { if (!canvas.current) return; const s = new Sketch(canvas.current); sketch.current = s; return () => { s.destroy(); sketch.current = null; }; }, [ready]);
  useEffect(() => { if (inn) sketch.current?.setTeams(inn.team, inn.bowlingTeam); }, [inn?.team, inn?.bowlingTeam, ready]);

  // Wide screens show the pitch all the time, so the second view starts as the stadium.
  const [wide, setWide] = useState(false);
  useEffect(() => { const m = matchMedia('(min-width: 900px)'), look = () => setWide(m.matches); look(); if (m.matches) setScene('stadium'); m.addEventListener('change', look); return () => m.removeEventListener('change', look); }, []);
  const mySeat = view.seats.find((s) => s.userId === session?.user.id)?.seat ?? '';

  // A new ball arrived live: act it out, and tell screen readers about the big moments only.
  useEffect(() => {
    if (!view.fresh || !last || !state) return;
    sketch.current?.play(last);
    if (last.isWicket || last.runs >= 4) setNews(`${last.commentary} ${last.score.runs} for ${last.score.wickets}.`);
    if (state.result?.winner) { const t = setTimeout(() => sketch.current?.win(state.result!.winner!), 1100); setNews(state.result.text); return () => clearTimeout(t); }
  }, [view.fresh]);

  // Moments worth a banner on any tab: an innings ends, someone wins, or your prediction is scored.
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 9000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => {
    if (!view.fresh || !state || !inn?.closed) return;
    const team = TEAMS[inn.team].name, choice = view.playerVotes?.cycle === state.cycle ? mostVoted(view.playerVotes.votes) : null;
    setNotice(state.result ? `${state.result.text}!${choice ? ` Fans’ player of the match: ${choice.names.join(' and ')}.` : ''} Next match starts now.` : `Innings over: ${team} make ${inn.runs}/${inn.wickets}. ${TEAMS[inn.bowlingTeam].name} need ${inn.runs + 1} to win.`);
  }, [view.fresh]);
  useEffect(() => {
    const s = view.settled;
    if (!s || !session || delay) return;
    api<{ predictions: { cycle: number; innings: number; over: number; points: number | null }[] }>(`/api/matches/${matchId}/predictions`).then(({ predictions }) => {
      const p = predictions.find((x) => x.cycle === s.cycle && x.innings === s.innings && x.over === s.over);
      if (p && p.points !== null) setNotice((n) => `${p.points === 10 ? 'Spot on! +10' : p.points ? 'So close! +3' : 'Not this time. +0'} points: over ${s.over} went for ${s.runs}.${n ? ` ${n}` : ''}`);
      if (p) checkBadges(true);
    }).catch(() => {});
  }, [view.settled]);
  // A badge is announced when it is won, by comparing with the ones this fan had a moment ago.
  const won = useRef<{ user: string; ids: string[] } | null>(null), userId = session?.user.id;
  const checkBadges = (tell: boolean) => {
    if (!userId) return;
    api<Card>(`/api/matches/${matchId}/me`).then(({ badges }) => {
      const now = badges.filter((b) => b.have >= b.need), before = won.current?.user === userId ? won.current.ids : null;
      const fresh = tell && before ? now.filter((b) => !before.includes(b.id)) : [];
      won.current = { user: userId, ids: now.map((b) => b.id) };
      if (fresh.length) setNotice((n) => `${n} New badge: ${fresh.map((b) => b.name).join(', ')}!`.trim());
    }).catch(() => {});
  };
  useEffect(() => { if (status === 'live' && won.current?.user !== userId) checkBadges(false); }, [status, userId]);
  useEffect(() => {
    const expired = () => { setNotice('Your login has run out. Log in again to carry on. Anything waiting to be sent is still saved on this phone.'); setLogin(true); };
    addEventListener('coc:expired', expired);
    return () => removeEventListener('coc:expired', expired);
  }, []);

  // Send what was waiting as soon as we are live, and try again while anything is left.
  const waiting = useOutbox().filter((i) => i.userId === session?.user.id && !isExpired(i)).length, [connection, setConnection] = useState(false), [sent, setSent] = useState<Flushed | null>(null);
  useEffect(() => { if (!sent) return; const t = setTimeout(() => setSent(null), 9000); return () => clearTimeout(t); }, [sent]);
  useEffect(() => {
    if (status !== 'live' || !waiting || !session) return;
    const send = () => void flush(session.user.id).then((r) => { if (r.said) setNotice(r.said); if (r.accepted + r.refused) setSent(r); });
    send();
    const t = setInterval(send, 4000);
    return () => clearInterval(t);
  }, [status, waiting, session]);
  // A friend's challenge opens the exact ball they faced, however long ago it was bowled.
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search), seq = Number(q.get('ball')), shot = [...TIMING.map(([, o]) => o), 'wicket' as const].find((o) => o === q.get('shot'));
    if (!Number.isInteger(seq) || seq < 1 || !shot) return;
    api<{ balls: Ball[]; maxOvers: number }>(`/api/matches/${matchId}/balls/${seq}`).then((r) => { setChallenge({ ...r, shot }); setBatting(r.balls.at(-1)!); }).catch((err) => setNotice(`${(err as Error).message}. Try the newest one instead.`));
  }, [matchId]);
  const stopBatting = () => { setBatting(null); if (challenge) { setChallenge(null); history.replaceState(null, '', location.pathname); } };
  // A friend's invitation opens their stand.
  useEffect(() => { const s = new URLSearchParams(location.search).get('stand') ?? ''; if (STANDS.includes(s)) { setStand(s); setScene('seat'); } }, []);

  useEffect(() => { const look = () => setTab(tabIn(location.hash)); look(); addEventListener('popstate', look); return () => removeEventListener('popstate', look); }, []);

  if (status === 'error') return <main className="wrap grid min-h-dvh place-content-center gap-4 p-6 text-center"><p className="font-hand text-3xl">No such match.</p><Link href="/" className="btn">Go to the live match</Link></main>;

  const bat = TEAMS[inn?.team ?? 'IND'], bowl = TEAMS[inn?.bowlingTeam ?? 'AUS'], stripes = bat.stripes;
  const colours = { '--a': bat.accent, '--b': bowl.accent, '--f1': stripes[0], '--f2': stripes[1], '--f3': stripes[2], '--beat': `${state ? (60 / matchPulse(state, last?.runs, last?.isWicket)).toFixed(2) : 0.8}s` } as React.CSSProperties;
  // Wides can't be hit, and a match needs its first balls in memory to be rebuilt.
  const playable = balls.findLast((b) => b.extraType !== 'wide') ?? null;
  const label = delay > 0 && status === 'live' ? `${delay}s behind` : STATUS[status];
  const caughtUp = status !== 'loading' && status !== 'syncing';
  const cut = status === 'reconnecting' || status === 'offline';
  // Keep the score pinned at the top if the fan had scrolled down, and never jump further than that.
  const show = (t: Tab) => { setTab(t); scrollTo({ top: Math.min(scrollY, (top.current?.offsetHeight ?? 0) + (strip.current?.offsetHeight ?? 0) + (extras.current?.offsetHeight ?? 0)) }); };
  // Each section has its own address, so Back works and a link can open one.
  const go = (t: Tab) => { if (t !== tab) history.pushState(null, '', `${location.pathname}${location.search}#${t.toLowerCase()}`); show(t); };
  const toPredict = () => { if (tab !== 'Live') go('Live'); setGlow(true); setTimeout(() => setGlow(false), 4000); requestAnimationFrame(() => { const h = document.getElementById('predict-title'); h?.focus({ preventScroll: true }); h?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }); };
  const replay = (b: Ball) => { if (!matchMedia('(min-width: 900px)').matches) setScene('pitch'); sketch.current?.play(b); if (scrollY > 200) scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  const flip = () => { const day = document.documentElement.classList.toggle('daylight'); try { localStorage.setItem('coc:theme', day ? 'day' : 'night'); } catch { /* fine */ } };

  return (
    <div style={colours} className="pb-24">
      <div className="paint" ref={top}><div className="wrap">
        <div className="flex items-center gap-1 px-3.5 py-2"><Brand />
          <button className="flex min-h-11 items-center gap-[7px] whitespace-nowrap px-1 text-sm font-bold" onClick={() => setConnection(true)}><span className={`live-dot ${status === 'live' ? '' : 'off'}`} /><span role="status">{label}</span></button>
          <button className="grid size-11 place-items-center" onClick={flip} aria-label="Switch between floodlight and daylight colours"><Contrast size={22} aria-hidden /></button>
          <button className="grid size-11 place-items-center" onClick={() => (session ? setAccount(true) : setLogin(true))} aria-label={session ? `Your account, ${session.user.name}` : 'Join or log in'}><CircleUserRound size={24} aria-hidden className={session ? 'text-four' : ''} /></button>
        </div>
      </div></div>
      <header className="board paint">
        {state ? <Scoreboard state={state} balls={balls} stopped={cut} /> : early ? <div className="early"><Scoreboard state={early} balls={[]} stopped /><noscript><p className="wrap px-3.5 pb-2 text-sm">This was the score when the page opened. Switch on JavaScript to follow it live.</p></noscript></div> : <div className="wrap flex h-[103px] items-center justify-between p-3.5" aria-label="Loading the score"><div className="grid gap-2"><div className="bone h-4 w-32" /><div className="bone h-10 w-40" /><div className="bone h-4 w-48" /></div><div className="bone size-24 !rounded-full" /></div>}
        <div role="status">
          {cut && <p className="bg-six px-3.5 py-2 text-[15px] font-bold text-on-accent">{status === 'offline' ? 'You’re offline.' : 'Hold on, we’ve lost signal.'} {state ? `This is the score ${view.savedAt && !view.fresh ? `saved at ${new Date(view.savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'at the last ball you saw'}. We’ll catch you up. Predict or chat now: it waits on this phone and is sent when you’re back.` : 'We’ll keep trying.'}</p>}
          {!cut && view.missed && view.missed.balls > 0 && <p className="bg-six px-3.5 py-2 text-[15px] font-bold text-on-accent">You missed {plural(view.missed.balls, 'ball')}: {plural(view.missed.runs, 'run')}, {plural(view.missed.wickets, 'wicket')}. All caught up{view.caughtUp ? ` in ${seconds(view.caughtUp.ms)}` : ''}, nothing lost.</p>}
          {!cut && notice && <p className="bg-ink px-3.5 py-2 text-[15px] font-bold text-bg">{notice}</p>}
        </div>
      </header>
      <div ref={strip}><LastBalls balls={balls} /></div>
      {/* On a phone the next prediction sits right under the score, so both show without scrolling. */}
      {tab === 'Live' && !wide && <div className={`wrap px-3.5 pt-2.5 min-[900px]:hidden ${state ? '' : 'early'}`}>{state || early ? <Predict compact matchId={matchId} state={(state ?? early)!} view={view} delayed={delay > 0} glow={glow} onLogin={() => setLogin(true)} /> : <div className="bone h-[152px]" />}</div>}
      <div className="wrap" ref={extras}>
        <Tour canPlay={Boolean(playable)} canCut={status === 'live'} onPredict={toPredict} onPlay={() => setBatting(playable)} onCut={() => feed.unplug(10)} onTrick={() => { go('Ask'); setTrick(true); }} />
        <Ribbon view={view} />
        <TopBar feed={feed} view={view} delay={delay} setDelay={changeDelay} waiting={waiting} sent={sent} />
      </div>
      <main className="wrap split">
        {/* On a phone the other tabs open straight at their content; the score stays pinned above. */}
        <div className={`stage ${tab === 'Live' ? '' : 'max-[899px]:hidden'}`}>
          {state ? <>
            {/* Phones show one view at a time; wide screens keep the pitch on top. */}
            <canvas ref={canvas} className={`h-[196px] w-full min-[900px]:block ${scene === 'pitch' ? 'block' : 'hidden'}`} role="img" aria-label="Sketch of the latest ball. The commentary describes every ball in words." />
            <div className="flex gap-2 px-3.5 pb-1 pt-3" role="group" aria-label="Choose a view">{SCENES.map(([v, label]) => <button key={v} className={`chip flex-1 justify-center !px-2 ${v === 'pitch' ? 'min-[900px]:hidden' : ''}`} aria-pressed={scene === v} onClick={() => setScene(v)}>{label}</button>)}</div>
            {scene === 'stadium' && <Stadium roar={view.roar} state={state} balls={balls} missed={view.missed?.balls ?? 0} seats={view.seats} mySeat={mySeat} onStand={(s) => { setStand(s); setScene('seat'); }} />}
            {scene === 'seat' && <MySeat matchId={matchId} state={state} view={view} mySeat={mySeat} stand={stand} setStand={setStand} userId={session?.user.id} onLogin={() => setLogin(true)} />}
            <div className="px-3.5 pt-3"><button className="btn w-full" disabled={!playable} onClick={() => setBatting(playable)}>Play this ball yourself</button><p className="mt-1.5 text-center text-[13px] text-muted">Face the ball just bowled. Would you have changed the match?</p></div>
            <Pulse state={state} last={last} /></> : <div className="bone m-3.5 h-[430px]" />}
          <Extras feed={feed} view={view} />
          {session?.user.role === 'admin' && <AdminBar matchId={matchId} />}
        </div>
        <div className="min-h-[60dvh] min-w-0 px-3.5 pb-6 pt-3">
          {!state ? <div className="grid gap-3"><div className="bone h-32" />{[1, 2, 3, 4].map((i) => <div key={i} className="bone h-10" />)}</div> : <>
            {tab === 'Live' && <>{wide && <Predict matchId={matchId} state={state} view={view} delayed={delay > 0} glow={glow} onLogin={() => setLogin(true)} />}{state.innings === 2 && <FansPlayer matchId={matchId} state={state} view={view} onLogin={() => setLogin(true)} />}<Feed balls={balls} blocked={view.blocked} summaries={view.summaries} cycle={state.cycle} onReplay={replay} onIfOnly={setChanged} /></>}
            {tab === 'Card' && <><Scorecard state={state} balls={balls} /><FansPlayer matchId={matchId} state={state} view={view} onLogin={() => setLogin(true)} /></>}
            {tab === 'Chat' && <Chat matchId={matchId} messages={view.chat} live={status === 'live'} onLogin={() => setLogin(true)} />}
            {tab === 'Ask' && <Ask matchId={matchId} view={view} delayed={delay > 0} trick={trick} onTrick={() => setTrick(false)} />}
            {tab === 'Ranks' && <Ranks board={view.board} stands={view.stands} seats={view.seats} mySeat={mySeat} />}
          </>}
        </div>
      </main>
      <footer className="wrap px-3.5 pb-8 pt-6 text-center">
        <p className="font-hand text-xl text-muted">For hearts that beat ball by ball.</p>
        <p className="mt-2 text-sm text-muted">The live match is simulated, with invented players. No ads, ever. Built for the Krikbuzz Live brief.</p>
        <p className="mt-1 flex flex-wrap justify-center gap-x-5 text-[15px] font-bold"><Link className="flex min-h-11 items-center underline" href="/proof">Don’t trust us. Test us.</Link><Link className="flex min-h-11 items-center underline" href="/finals">Real finals</Link><Link className="flex min-h-11 items-center underline" href="/updates">What’s new</Link></p>
      </footer>
      <nav className="tabs paint" aria-label="Match sections"><div className="mx-auto flex max-w-[560px]">{TABS.map(([t, Icon]) => <a key={t} href={`#${t.toLowerCase()}`} aria-current={t === tab ? 'page' : undefined} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(t); }}><Icon size={23} aria-hidden />{t}</a>)}</div></nav>
      <p className="sr-only" aria-live="polite">{news}</p>
      <IfOnly ball={changed} balls={balls} ready={caughtUp} state={state} onClose={() => setChanged(null)} />
      <PlayBall ball={batting} balls={balls} ready={caughtUp} state={state} challenge={challenge} onClose={stopBatting} />
      <Connection open={connection} view={view} label={label} onClose={() => setConnection(false)} />
      <AuthDialog open={login} onClose={() => setLogin(false)} />
      <PlayerCard matchId={matchId} open={account && Boolean(session)} onClose={() => setAccount(false)} />
    </div>
  );
}

/** What's on now, what's next and what just finished. */
function Ribbon({ view }: { view: View }) {
  const s = view.state;
  if (!s) return <div className="px-3.5 pb-2.5"><div className="bone h-11 w-64" /></div>;
  const inn = currentInnings(s), next = FIXTURES[(s.cycle + 1) % FIXTURES.length];
  const box = 'flex min-h-11 flex-none items-center gap-1.5 whitespace-nowrap rounded-[10px] border bg-surface px-3 text-sm font-bold';
  const team = (c: string) => <><Flag code={TEAMS[c].flag} label={TEAMS[c].name} />{c}</>;
  return (
    <ul className="scroller !mx-0 !mb-0 !mt-0 px-3.5 pb-2.5" aria-label="Matches" tabIndex={0}>
      <li className={`${box} border-ink`}><span className="live-dot" /><span className="text-xs text-muted">T{s.maxOvers}</span>{team(inn.team)} {inn.runs}/{inn.wickets}<span className="text-muted">v</span>{team(inn.bowlingTeam)}</li>
      <li><Link href="/finals" className={`${box} border-line`}><span className="text-xs text-muted">REAL</span>World Cup finals</Link></li>
      <li className={`${box} border-line`}><span className="text-xs text-muted">NEXT</span>{team(next[1])}<span className="text-muted">v</span>{team(next[0])}</li>
      {view.results.slice(0, 3).map((r) => <li key={r.cycle} className={`${box} border-line`}><span className="text-xs text-muted">RESULT</span>{r.text}</li>)}
    </ul>
  );
}
