// The browser's side of the live feed. It works out the score itself, by applying each ball with the
// same rules engine the server uses, so what a fan sees is always built from real deliveries.
import { applyBall, newMatch } from '../engine/rules.ts';
import type { Ball, ChatMessage, InningsSummary, LeaderRow, MatchState, ServerEvent, StandRow } from '../shared/types.ts';
import type { Seat } from '../shared/seats.ts';
import { api } from './api.ts';
import { report } from './report.ts';

export type Status = 'loading' | 'live' | 'syncing' | 'reconnecting' | 'offline' | 'error';
export interface PastResult { cycle: number; text: string; first: string; second: string; firstScore: string; secondScore: string }
type Settled = Extract<ServerEvent, { type: 'leaderboard' }>['settled'];
type Votes = Extract<ServerEvent, { type: 'votes' }>;
export interface View {
  status: Status;
  state: MatchState | null;
  balls: Ball[];
  /** Goes up only for a ball seen as it happens, never for replayed ones, so celebrations don't pile up. */
  fresh: number;
  summaries: InningsSummary[];
  results: PastResult[];
  board: LeaderRow[] | null;
  chat: ChatMessage[] | null;
  seats: Seat[];
  votes: Votes | null;
  settled: Settled;
  missed: { balls: number; runs: number; wickets: number } | null;
  savedAt: number | null;
  stands: StandRow[];
  playerVotes: { cycle: number; votes: Record<string, number> } | null;
  /** The latest stands to call an over exactly. */
  roar: { over: number; stands: { stand: string; fans: number }[] } | null;
  /** Balls whose AI line was stopped by the fact check. */
  blocked: number[];
  /** While the plug is pulled: when it goes back in. */
  plugBack: number | null;
  /** The network won't allow a live connection, so new balls are fetched every couple of seconds instead. */
  slow: boolean;
  /** How the last reconnect went: balls caught up, and the time from starting to connect until live again. */
  caughtUp: { balls: number; ms: number } | null;
}
/** About an hour of balls. A phone away for longer opens the current match in full instead of replaying them all. */
const LONGEST_REPLAY = 1500;
interface Welcome { type: 'welcome'; now: number; streamId: string; lastSeq: number; replaying: number; reset: boolean; truncated: boolean }

/** How long a live connection may take to open before we fetch balls the ordinary way. */
const OPEN_MS = 6000, FETCH_EVERY_MS = 2000, TRY_SOCKET_AGAIN = 15;
const EMPTY: View = { status: 'loading', slow: false, state: null, balls: [], fresh: 0, summaries: [], results: [], board: null, chat: null, seats: [], votes: null, settled: null, missed: null, savedAt: null, stands: [], playerVotes: null, roar: null, blocked: [], plugBack: null, caughtUp: null };

export class MatchFeed {
  view: View = EMPTY;
  /** Seconds to hold everything back, so the score never runs ahead of the fan's TV. */
  delay = 0;
  private listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private queue: { at: number; event: ServerEvent }[] = [];
  private held: { at: number; event: ServerEvent }[] = [];
  private received = 0;
  /** An empty card for the match in progress. It is shown only once its balls are in, so nobody sees a false 0/0. */
  private blank: MatchState | null = null;
  private fetches = 0;
  /** Goes up with every new attempt, so an old one that finishes late is ignored. */
  private turn = 0;
  private streamId = '';
  private clockOffset = 0;
  private attempts = 0;
  private lastHeard = 0;
  private connectStarted = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private timers: ReturnType<typeof setInterval>[] = [];
  private missedTimer?: ReturnType<typeof setTimeout>;
  private replayLeft = 0;
  private wasLive = false;
  private running = false;
  private unplugged = false;
  private savedAt = 0;

  constructor(readonly matchId: string) {}

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  snapshot = () => this.view;
  private set(change: Partial<View>) { this.view = { ...this.view, ...change }; this.listeners.forEach((fn) => fn()); }

  start() {
    this.running = true;
    this.restore();
    this.timers = [setInterval(() => this.release(), 100), setInterval(() => this.checkAlive(4000), 5000)];
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('pageshow', this.wake);
    addEventListener('online', this.wake);
    void this.connect();
  }
  stop() {
    this.running = false;
    this.timers.forEach(clearInterval);
    clearTimeout(this.retry);
    clearTimeout(this.missedTimer);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('pageshow', this.wake);
    removeEventListener('online', this.wake);
    this.drop();
  }

  // ---------- connection ----------
  private async connect(): Promise<void> {
    if (!this.running || this.unplugged) return;
    this.drop();
    clearTimeout(this.retry);
    this.connectStarted = performance.now();
    const turn = ++this.turn;
    try {
      const page = await api<{ state: MatchState; summaries: InningsSummary[]; results: PastResult[] }>(`/api/matches/${this.matchId}`);
      if (!this.running || this.unplugged || turn !== this.turn) return;
      // First visit: begin from an empty scorecard and ask for every ball of this match.
      if (!this.view.state || page.state.seq - this.view.state.seq > LONGEST_REPLAY) this.begin(page.state);
      // With a TV delay, results and summaries the fan hasn't reached yet wait their turn.
      const at = this.view.state, seen = (cycle: number, innings: number) => !this.delay || !at || cycle < at.cycle || (cycle === at.cycle && (innings < at.innings || Boolean(at.result)));
      page.summaries.filter((s) => !seen(s.cycle, s.innings)).forEach((s) => this.hold({ type: 'innings_summary', ...s }, s.ts));
      this.set({ summaries: page.summaries.filter((s) => seen(s.cycle, s.innings)), results: page.results.filter((r) => seen(r.cycle, 2)) });
      void this.loadSide();
    } catch (err) {
      if (turn !== this.turn) return;
      if ((err as { status?: number }).status === 404) { this.set({ status: 'error' }); return; }
      this.lost();
      return;
    }
    const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws?matchId=${this.matchId}&since=${this.received}`);
    this.socket = socket;
    socket.onmessage = (m) => { if (socket === this.socket) this.hear(JSON.parse(m.data)); };
    // Some networks block WebSockets. If this one never says hello, the balls still come, by ordinary requests.
    let greeted = false;
    socket.addEventListener('message', () => { greeted = true; });
    const giveUp = () => { if (socket === this.socket && !greeted) { this.drop(); this.fetches = 0; void this.fetchBalls(); } };
    const patience = setTimeout(giveUp, this.view.slow ? 2000 : OPEN_MS);
    socket.onclose = () => { clearTimeout(patience); if (greeted) { if (socket === this.socket) this.lost(); } else giveUp(); };
  }
  private async fetchBalls(): Promise<void> {
    if (!this.running || this.unplugged) return;
    const turn = ++this.turn;
    try {
      const { balls } = await api<{ balls: Ball[] }>(`/api/matches/${this.matchId}/balls?since=${this.received}`, undefined, (h) => {
        // No welcome message here, so the server's clock comes from the reply. Without it a wrong phone clock would break the TV delay.
        const now = Date.parse(h.get('date') ?? ''); if (!this.wasLive && now) this.clockOffset = Date.now() - now;
      });
      if (!this.running || this.unplugged || turn !== this.turn) return;
      const back = this.view.status !== 'live';
      if (back && this.wasLive && balls.length) this.set({ missed: { balls: 0, runs: 0, wickets: 0 }, status: 'syncing' });
      for (const b of balls) { this.received = b.seq; this.queue.push({ at: b.ts + this.clockOffset, event: b }); }
      this.release(back);
      this.set({ slow: true });
      if (back) this.nowLive();
    } catch { if (turn === this.turn) this.lost(); return; }
    // Chat and ranks come every 10 seconds. Now and then, try for a real connection again.
    if (this.fetches % 5 === 4) void this.loadSide();
    this.retry = setTimeout(() => void (++this.fetches % TRY_SOCKET_AGAIN ? this.fetchBalls() : this.connect()), FETCH_EVERY_MS);
  }
  private async loadSide() {
    const [board, chat, seats, players, checks] = await Promise.allSettled([
      api<{ leaderboard: LeaderRow[]; stands: StandRow[] }>(`/api/matches/${this.matchId}/leaderboard`), api<{ messages: ChatMessage[] }>(`/api/matches/${this.matchId}/chat`), api<{ seats: Seat[] }>(`/api/matches/${this.matchId}/seats`), api<NonNullable<View['playerVotes']>>(`/api/matches/${this.matchId}/player-votes`), api<{ blocked: number[] }>(`/api/matches/${this.matchId}/fact-checks`)]);
    if (checks.status === 'fulfilled') this.set({ blocked: checks.value.blocked });
    // The table and votes would give away points from overs the fan hasn't seen; the held-back updates bring them in time.
    if (board.status === 'fulfilled' && !this.delay) this.set({ board: board.value.leaderboard, stands: board.value.stands });
    if (chat.status === 'fulfilled') {
      const early = (m: ChatMessage) => this.delay > 0 && m.ts + this.clockOffset + this.delay * 1000 > Date.now();
      this.set({ chat: chat.value.messages.filter((m) => !early(m)) });
      chat.value.messages.filter(early).forEach((m) => this.hold({ type: 'chat', ...m }, m.ts));
    }
    if (seats.status === 'fulfilled') this.set({ seats: seats.value.seats });
    if (players.status === 'fulfilled' && !this.delay) this.set({ playerVotes: players.value });
  }
  /** Keeps something from the past until a delayed fan reaches it. Apart from the queue, so it can never block or reorder a ball. */
  private hold(event: ServerEvent, ts: number) {
    this.held.push({ at: ts + this.clockOffset, event });
  }
  private begin(server: MatchState) {
    this.queue = []; this.held = [];
    this.received = server.startSeq;
    this.wasLive = false;
    this.blank = newMatch(server.cycle, server.startSeq, server.maxOvers);
    this.set({ state: null, balls: [] });
  }
  /** Something doesn't add up, so forget everything and load the match again. */
  private startOver() { report('rebuilt'); this.set({ state: null }); void this.connect(); }

  private drop() { const s = this.socket; this.socket = null; s?.close(); }
  private lost() {
    this.drop();
    if (!this.running) return;
    this.set({ status: navigator.onLine === false ? 'offline' : 'reconnecting' });
    if (this.unplugged) return;
    // Wait longer each time, with some randomness, so 100,000 fans don't all come back in the same second.
    const wait = Math.min(10_000, 400 * 2 ** this.attempts++) * (0.5 + Math.random() / 2);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.connect(), wait);
  }
  /** A phone that slept can hold a connection that looks open but is dead. Test it straight away. */
  private wake = () => {
    if (document.visibilityState === 'hidden' || this.unplugged) return;
    if (!this.socket || this.socket.readyState > WebSocket.OPEN) { this.attempts = 0; void this.connect(); } else this.checkAlive(2500, true);
  };
  private checkAlive(patience: number, now = false) {
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN || (!now && Date.now() - this.lastHeard < 8000)) return;
    const asked = Date.now();
    socket.send('ping');
    setTimeout(() => { if (socket === this.socket && this.lastHeard < asked) this.lost(); }, patience);
  }
  /** For the demo: cut the connection on purpose, then watch it catch up. */
  unplug(seconds: number) {
    if (this.unplugged) return;
    this.unplugged = true;
    this.set({ plugBack: Date.now() + seconds * 1000 });
    this.lost();
    setTimeout(() => { this.unplugged = false; this.set({ plugBack: null }); this.attempts = 0; void this.connect(); }, seconds * 1000);
  }

  // ---------- messages ----------
  private hear(e: ServerEvent | Welcome | { type: 'pong' }) {
    this.lastHeard = Date.now();
    if (e.type === 'pong') return;
    if (e.type === 'welcome') {
      if (e.reset || e.truncated || (this.streamId && this.streamId !== e.streamId)) { this.streamId = e.streamId; return this.startOver(); }
      this.streamId = e.streamId;
      if (this.view.slow) this.set({ slow: false });
      this.clockOffset = Date.now() - e.now;
      this.attempts = 0;
      this.replayLeft = e.replaying;
      if (this.wasLive && e.replaying > 0) this.set({ missed: { balls: 0, runs: 0, wickets: 0 }, status: 'syncing' });
      if (!e.replaying) this.nowLive();
      return;
    }
    if (e.type === 'ball') this.received = e.seq;
    this.queue.push({ at: e.type === 'ball' ? e.ts + this.clockOffset : Date.now(), event: e });
    if (this.replayLeft > 0 && e.type === 'ball' && --this.replayLeft === 0) { this.release(true); this.nowLive(); } else if (!this.replayLeft) this.release();
  }
  private nowLive() {
    this.wasLive = true;
    this.set({ status: 'live', state: this.view.state ?? this.blank });
    if (this.view.missed) { this.set({ caughtUp: { balls: this.view.missed.balls, ms: performance.now() - this.connectStarted } }); report('caught_up', { ms: this.view.caughtUp!.ms }); clearTimeout(this.missedTimer); this.missedTimer = setTimeout(() => this.set({ missed: null }), 8000); }
  }

  /** Shows every event whose time has come. With no TV delay that means at once. */
  private release(replaying = false) {
    const due: ServerEvent[] = [];
    while (this.queue.length && (!this.delay || this.queue[0].at + this.delay * 1000 <= Date.now())) due.push(this.queue.shift()!.event);
    const past = (h: { at: number }) => h.at + this.delay * 1000 <= Date.now();
    if (this.held.some(past)) { due.push(...this.held.filter(past).map((h) => h.event)); this.held = this.held.filter((h) => !past(h)); }
    if (!due.length) return;
    const v: View = { ...this.view };
    const newBalls: Ball[] = [];
    for (const e of due) {
      if (e.type === 'ball') {
        v.state ??= this.blank;
        if (!v.state || e.seq <= v.state.seq) continue;
        if (e.seq !== v.state.seq + 1) return this.startOver();
        try { v.state = applyBall(v.state, e); } catch { return this.startOver(); }
        newBalls.push(e);
        if (this.view.missed && replaying) v.missed = { balls: v.missed!.balls + 1, runs: v.missed!.runs + e.totalRuns, wickets: v.missed!.wickets + (e.isWicket ? 1 : 0) };
      } else if (e.type === 'commentary_update') {
        const line = { commentary: e.commentary, commentarySource: e.source };
        const i = newBalls.findIndex((b) => b.seq === e.ballSeq);
        if (i >= 0) newBalls[i] = { ...newBalls[i], ...line }; else v.balls = v.balls.map((b) => (b.seq === e.ballSeq ? { ...b, ...line } : b));
      } else if (e.type === 'chat') { if (!v.chat?.some((m) => m.id === e.id)) v.chat = [...(v.chat ?? []), e].slice(-100);
      } else if (e.type === 'chat_hidden') { v.chat = v.chat?.filter((m) => m.id !== e.id) ?? null;
      } else if (e.type === 'leaderboard') { v.board = e.leaderboard; v.stands = e.stands; v.settled = e.settled;
      } else if (e.type === 'seat') v.seats = [...v.seats.filter((s) => s.seat !== e.seat && s.userId !== e.userId), { seat: e.seat, userId: e.userId, name: e.name }];
      else if (e.type === 'roar') v.roar = { over: e.over, stands: e.stands };
      else if (e.type === 'line_blocked') v.blocked = [...v.blocked, e.ballSeq].slice(-300);
      else if (e.type === 'votes') v.votes = e;
      else if (e.type === 'player_votes') v.playerVotes = e;
      else if (e.type === 'innings_summary') v.summaries = [e, ...v.summaries.filter((s) => s.innings !== e.innings || s.cycle !== e.cycle)].slice(0, 2);
    }
    if (newBalls.length) {
      v.balls = [...v.balls, ...newBalls].slice(-320);
      if (newBalls.length === 1 && !replaying) v.fresh++;
      if (v.state?.result) v.results = [resultRow(v.state), ...v.results.filter((r) => r.cycle !== v.state!.cycle)];
    }
    this.set(v);
    this.save();
  }

  // ---------- the offline scorecard ----------
  private save() {
    if (Date.now() - this.savedAt < 2000 || !this.view.state) return;
    this.savedAt = Date.now();
    const { state, balls, summaries, results, board, stands, chat, seats } = this.view;
    try { localStorage.setItem(`coc:match:${this.matchId}`, JSON.stringify({ streamId: this.streamId, at: Date.now(), state, balls, summaries, results, board, stands, chat, seats })); } catch { /* storage is full or blocked: only offline reading is lost */ }
  }
  private restore() {
    try {
      const s = JSON.parse(localStorage.getItem(`coc:match:${this.matchId}`) ?? 'null');
      if (!s?.state) return;
      this.streamId = s.streamId;
      this.received = s.state.seq;
      this.set({ state: s.state, balls: s.balls, summaries: s.summaries, results: s.results, board: s.board ?? null, stands: s.stands ?? [], chat: s.chat ?? null, seats: s.seats ?? [], savedAt: s.at, status: 'syncing' });
    } catch { /* start fresh */ }
  }
}

function resultRow(s: MatchState): PastResult {
  const line = (i: MatchState['inns'][number]) => `${i.runs}/${i.wickets}`;
  return { cycle: s.cycle, text: s.result!.text, first: s.inns[0].team, second: s.inns[1].team, firstScore: line(s.inns[0]), secondScore: line(s.inns[1]) };
}
