// Draws the match as a living sketch. Each line is redrawn with a tiny wobble a few times a second,
// so the players look hand-drawn. It only shows what the ball data says; it never decides anything.
import type { Ball } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';

type Point = [number, number];
type Pair = [number, number];
type Moment = 'dot' | 'runs' | 'four' | 'six' | 'wide' | 'noball' | 'wicket' | 'win';
interface Action { what: Moment; text: string; how: string; runs: number; start: number; length: number }
interface Pose { x: number; y: number; shirt: string; size?: number; facing?: 1 | -1; lean?: number; pads?: boolean; trousers?: string; hat?: string; wideHat?: boolean; skin?: string; frontArm: Pair; backArm: Pair; frontLeg: Pair; backLeg: Pair; bat?: number }

const LOOK: Record<Moment, { color: string; emoji: string[] }> = {
  dot: { color: '--muted', emoji: ['🤫', '🧱'] }, runs: { color: '--text', emoji: ['🏃', '💨'] },
  four: { color: '--four', emoji: ['🔥', '👏', '⚡'] }, six: { color: '--six', emoji: ['🚀', '🤯', '🎆'] },
  wide: { color: '--extra', emoji: ['🙆', '😬'] }, noball: { color: '--extra', emoji: ['🚨', '😱'] },
  wicket: { color: '--wicket', emoji: ['☝️', '💔', '😭'] }, win: { color: '--six', emoji: ['🏆', '🎉', '🥳', '🎊'] },
};
const HEIGHT = 196, GROUND = 166, WOOD = '#e5b567';
const STAND = { frontLeg: [8, 4] as Pair, backLeg: [-8, -4] as Pair };
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * clamp(t);
const rad = (deg: number) => (deg * Math.PI) / 180;

export function momentOf(b: Ball): { what: Moment; text: string } {
  if (b.isWicket) return { what: 'wicket', text: 'OUT!' };
  if (b.extraType === 'wide') return { what: 'wide', text: 'WIDE' };
  if (b.extraType === 'noball') return { what: 'noball', text: 'NO BALL' };
  if (b.runs === 6) return { what: 'six', text: 'SIX!' };
  if (b.runs === 4) return { what: 'four', text: 'FOUR!' };
  return b.totalRuns ? { what: 'runs', text: `+${b.totalRuns}` } : { what: 'dot', text: 'Dot!' };
}

export class Sketch {
  private g: CanvasRenderingContext2D;
  private width = 390;
  private action: Action | null = null;
  private frame = 0;
  private lastDraw = 0;
  private lastWobble = 0;
  private wobble = 0;
  private next: [string, string] | null = null;
  private winner = '';
  private stroke = 0;
  private visible = true;
  private ink = '#e8eefc';
  private batting = TEAMS.IND;
  private bowling = TEAMS.AUS;
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private cleanUp: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    const seen = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.wakeUp(); });
    const size = new ResizeObserver(() => this.resize());
    const theme = new MutationObserver(() => this.redraw());
    seen.observe(canvas); size.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const wake = () => this.wakeUp();
    document.addEventListener('visibilitychange', wake);
    this.cleanUp = [() => seen.disconnect(), () => size.disconnect(), () => theme.disconnect(), () => document.removeEventListener('visibilitychange', wake), () => cancelAnimationFrame(this.frame)];
    void document.fonts.load('700 40px Kalam').then(wake);
  }
  destroy() { this.cleanUp.forEach((fn) => fn()); }
  /** A win keeps the stage for its full length, so the next match's shirts wait until the party is over. */
  setTeams(batting: string, bowling: string) { this.next = [batting, bowling]; if (!this.partying()) this.changeShirts(); this.redraw(); }
  private changeShirts() { if (this.next) { this.batting = TEAMS[this.next[0]]; this.bowling = TEAMS[this.next[1]]; this.next = null; } }
  private partying() { return this.action?.what === 'win' && performance.now() - this.action.start < this.action.length; }

  /** A new ball replaces the old celebration, so the picture never falls behind the match. */
  play(ball: Ball) {
    if (this.partying()) return;
    this.changeShirts();
    this.action = { ...momentOf(ball), how: ball.wicketType ?? '', runs: ball.runs + ball.extras, start: performance.now(), length: 1450 };
    this.redraw();
  }
  win(team: string) {
    this.winner = team;
    this.action = { what: 'win', text: `${TEAMS[team].name.toUpperCase()} WIN!`, how: '', runs: 0, start: performance.now(), length: 4600 };
    this.redraw();
  }

  // ---------- timing: stops when hidden, off screen or when motion is turned off ----------
  private resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.width = this.canvas.clientWidth || 390;
    this.canvas.width = this.width * ratio;
    this.canvas.height = HEIGHT * ratio;
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.redraw();
  }
  private redraw() { this.lastDraw = 0; this.wakeUp(); }
  private wakeUp() { if (!this.frame) this.frame = requestAnimationFrame(this.tick); }
  private tick = (now: number) => {
    this.frame = 0;
    if (document.hidden || !this.visible) return;
    if (this.action || now - this.lastDraw > 110) {
      if (now - this.lastWobble > 110) { this.wobble = (this.wobble + 1) % 4; this.lastWobble = now; }
      this.draw(now);
      this.lastDraw = now;
    }
    if (!this.still) this.frame = requestAnimationFrame(this.tick);
  };

  // ---------- pencil ----------
  private css(name: string) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  private shake(amount = 1.3) { const x = Math.sin(++this.stroke * 127.1 + this.wobble * 311.7) * 43758.5; return (x - Math.floor(x) - 0.5) * amount; }
  private line(points: Point[], width: number, color: string) {
    const { g } = this;
    g.beginPath(); g.lineWidth = width; g.strokeStyle = color; g.lineCap = g.lineJoin = 'round';
    points.forEach(([x, y], i) => (i ? g.lineTo(x + this.shake(), y + this.shake()) : g.moveTo(x + this.shake(), y + this.shake())));
    g.stroke();
  }
  private limb(points: Point[], width: number, color: string) { this.line(points, width + 3.4, this.ink); this.line(points, width, color); }
  private circle(x: number, y: number, r: number, fill: string | null, outline: string | null = this.ink, width = 1.8) {
    const { g } = this;
    g.beginPath();
    for (let i = 0; i <= 12; i++) { const a = (i * Math.PI) / 6; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r + this.shake(0.8), y + Math.sin(a) * r + this.shake(0.8)); }
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (outline) { g.lineWidth = width; g.strokeStyle = outline; g.stroke(); }
  }
  /** A person: every joint is an angle, 0 pointing down, so a pose is just a few numbers. */
  private person(p: Pose) {
    const d = p.facing ?? 1, k = p.size ?? 1;
    const from = (at: Point, angle: number, length: number): Point => [at[0] + d * Math.sin(rad(angle)) * length * k, at[1] + Math.cos(rad(angle)) * length * k];
    const hip: Point = [p.x, p.y - 34 * k], neck = from(hip, 180 - (p.lean ?? 0), 24);
    const joint = (start: Point, [a, b]: Pair, length: number): Point[] => { const mid = from(start, a, length); return [start, mid, from(mid, b, length)]; };
    const legs = { width: (p.pads ? 7 : 5) * k, color: p.pads ? '#f8fafc' : (p.trousers ?? '#cbd5e1') };
    this.limb(joint(hip, p.backLeg, 17), legs.width, legs.color);
    this.limb(joint(neck, p.backArm, 12), 5 * k, p.shirt);
    this.limb(joint(hip, p.frontLeg, 17), legs.width, legs.color);
    this.limb([hip, neck], 13 * k, p.shirt);
    const head = from(neck, 180 - (p.lean ?? 0) * 0.6, 11);
    this.circle(...head, 7.5 * k, p.skin ?? '#b97a4e');
    this.g.fillStyle = p.hat ?? p.shirt;
    this.g.beginPath(); this.g.arc(head[0], head[1] - 1.5 * k, 8 * k, Math.PI, 0); this.g.fill();
    this.line([[head[0] - (p.wideHat ? 12 : 7) * k, head[1] - 1.5 * k], [head[0] + (p.wideHat ? 12 : d * 12) * k, head[1] - 1.5 * k]], 2.4 * k, this.ink);
    const arm = joint(neck, p.frontArm, 12);
    this.limb(arm, 5 * k, p.shirt);
    if (p.bat !== undefined) { const grip = from(arm[2], p.bat, 9), end = from(arm[2], p.bat, 33); this.line([arm[2], grip], 4, this.ink); this.line([grip, end], 9.5, this.ink); this.line([grip, end], 6.5, WOOD); }
  }
  private running(phase: number): Pick<Pose, 'frontLeg' | 'backLeg'> {
    const s = Math.sin(phase) * 42, c = Math.cos(phase) * 70;
    return { backLeg: [s, s - Math.max(0, -c)], frontLeg: [-s, -s - Math.max(0, c)] };
  }

  // ---------- the picture ----------
  private draw(now: number) {
    const { g, width: W } = this;
    this.stroke = 0;
    let a = this.action;
    if (a && now - a.start > a.length && (!this.still || a.what === 'win')) { a = this.action = null; this.changeShirts(); }
    // With motion turned off, show one finished frame of the moment instead.
    const ms = a ? (this.still ? a.length * 0.72 : now - a.start) : 0;
    const after = clamp((ms - 650) / 800);
    const what = a && after > 0 ? a.what : null;
    const light = document.documentElement.classList.contains('daylight');
    const party = what === 'four' || what === 'six' || what === 'win';
    this.ink = light ? '#1c2333' : '#e8eefc';
    g.clearRect(0, 0, W, HEIGHT);
    this.stadium(now, light, party);
    this.stumps(what === 'wicket' && (a!.how === 'bowled' || a!.how === 'run out' || a!.how === 'stumped'), after);
    this.umpire(now, light, what);
    const bowlerX = this.bowler(ms, what, after);
    this.batter(now, ms, a, what, after);
    if (a && a.what !== 'win') this.ball(ms, a, after, bowlerX);
    if (what === 'six' && after > 0.72) this.crackedGlass();
    if (what === 'six' || what === 'win') this.fireworks(now, what === 'win' ? 5 : 2);
    if (what === 'win') this.trophy(now);
    if (a && what) this.shout(a, now, ms, after);
  }
  private stadium(now: number, light: boolean, party: boolean) {
    const { g, width: W } = this, colors = [this.batting.accent, this.bowling.accent];
    const sky = g.createLinearGradient(0, 0, 0, 116);
    sky.addColorStop(0, light ? '#8fcdf0' : '#0b1430'); sky.addColorStop(1, light ? '#e8f6fb' : '#24355c');
    g.fillStyle = sky; g.fillRect(0, 0, W, 116);
    if (light) {
      this.circle(W * 0.5, 30, 12, '#fcd34d', this.ink, 1.6);
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; this.line([[W * 0.5 + Math.cos(a) * 17, 30 + Math.sin(a) * 17], [W * 0.5 + Math.cos(a) * 23, 30 + Math.sin(a) * 23]], 1.8, '#d97706'); }
      for (const [at, y] of [[0.24, 40], [0.74, 34]]) { g.fillStyle = '#fff'; g.beginPath(); for (const [dx, dy, r] of [[-14, 3, 8], [0, -2, 11], [14, 3, 8]]) { g.moveTo(W * at + dx + r, y + dy); g.arc(W * at + dx, y + dy, r, 0, 7); } g.fill(); }
    }
    for (const x of [26, W - 26]) {
      this.line([[x, 112], [x, 34]], 2.5, this.ink);
      for (let i = 0; i < 6; i++) this.circle(x - 9 + (i % 3) * 9, 20 + Math.floor(i / 3) * 9, 3.2, light ? '#fff' : '#fde68a', this.ink, 1.2);
      if (light) continue;
      const glow = g.createRadialGradient(x, 24, 2, x, 24, 90);
      glow.addColorStop(0, 'rgba(253,230,138,.2)'); glow.addColorStop(1, 'rgba(253,230,138,0)');
      g.fillStyle = glow; g.fillRect(x - 90, 0, 180, 130);
    }
    for (let row = 0; row < 3; row++) for (let i = 0; i < Math.ceil(W / 17); i++) {
      const x = i * 17 + (row % 2) * 8, jump = party ? Math.abs(Math.sin(now / 110 + i * 0.6)) * 8 : Math.sin(now / 700 + i * 2 + row) * 0.8, y = 82 + row * 12 - jump;
      this.circle(x, y, 4.6, [...colors, this.batting.stripes[(i + row) % 3]][(i * 5 + row * 3) % 3], this.ink, 1);
      if (party && (i + row) % 3 === 0) this.line([[x - 3, y - 3], [x - 6, y - 10]], 1.4, this.ink);
    }
    g.fillStyle = this.css('--turf'); g.fillRect(0, 116, W, HEIGHT);
    g.fillStyle = 'rgba(255,255,255,.13)'; for (let x = 0; x < W; x += 96) { g.beginPath(); g.moveTo(x + 14, 116); g.lineTo(x + 58, 116); g.lineTo(x + 48, HEIGHT); g.lineTo(x, HEIGHT); g.fill(); }
    this.line([[0, 116], [W * 0.3, 115], [W * 0.7, 117], [W, 116]], 2, this.ink);
    g.fillStyle = light ? '#e2cd9a' : '#a98f5c';
    g.beginPath(); g.moveTo(48, GROUND - 5); g.lineTo(W - 92, GROUND - 5); g.lineTo(W - 78, GROUND + 9); g.lineTo(34, GROUND + 9); g.fill();
    for (let i = 0; i < W / 47; i++) this.line([[i * 47 + 12, 184], [i * 47 + 16, 178]], 1.3, this.ink);
  }
  private stumps(broken: boolean, t: number) {
    const k = broken ? t : 0;
    for (let i = 0; i < 3; i++) { const x = 58 + i * 6; this.line([[x, GROUND], [x + (i - 1) * 16 * k - 6 * k, GROUND - 27 + (i % 2 ? -10 : 6) * k]], 3, WOOD); }
    this.line(broken ? [[52 - 20 * t, GROUND - 29 - 50 * t], [62 - 20 * t, GROUND - 32 - 58 * t]] : [[57, GROUND - 29], [71, GROUND - 29]], 2.2, broken ? this.css('--wicket') : this.ink);
  }
  /** The real signals: both arms up for six, a wave for four, arms out for wide, one arm out for no-ball, finger up for out. */
  private umpire(now: number, light: boolean, what: Moment | null) {
    const down: Pair = [-10, -5];
    const signals: Partial<Record<Moment, [Pair, Pair]>> = {
      six: [[158, 172], [-158, -172]], four: [[75 + Math.sin(now / 90) * 35, 80], down],
      wide: [[90, 90], [-90, -90]], noball: [[90, 90], down], wicket: [[165, 180], down],
    };
    const [frontArm, backArm] = (what && signals[what]) || [[12, 5] as Pair, [-12, -5] as Pair];
    this.person({ x: this.width * 0.55, y: GROUND - 8, size: 0.86, shirt: light ? '#f8fafc' : '#e2e8f0', trousers: '#334155', hat: '#f8fafc', wideHat: true, skin: '#8d5a3b', frontArm, backArm, ...STAND });
  }
  private bowler(ms: number, what: Moment | null, t: number): number {
    const W = this.width, bowling = ms > 0 && ms < 520, happy = what === 'wicket' || (what === 'win' && this.winner === this.bowling.code), sad = what === 'six' || what === 'four';
    const x = ms > 0 ? mix(W - 30, W * 0.72, ms / 350) : W - 44, swing = mix(-60, 250, (ms - 180) / 300);
    this.person({
      x: x - (happy ? 20 * t : 0), y: GROUND - (happy ? Math.abs(Math.sin(t * 9)) * 20 : 0), facing: -1, shirt: this.bowling.accent, lean: bowling ? 14 : 0,
      ...(bowling ? this.running(ms / 48) : STAND),
      frontArm: happy ? [165, 175] : sad ? [150, 20] : bowling ? [swing, swing] : [14, 8],
      backArm: happy ? [-165, -175] : sad ? [-150, -20] : bowling && ms < 350 ? [70, 100] : [-14, -8],
    });
    return x;
  }
  private batter(now: number, ms: number, a: Action | null, what: Moment | null, t: number) {
    const swing = a?.what === 'wide' ? 0 : clamp((ms - 560) / 170), idle = 8 + Math.sin(now / 230) * 8;
    const pose: Pose = {
      x: 98, y: GROUND, shirt: this.batting.accent, pads: true, lean: 16, backLeg: [-18, -4], frontLeg: [26, 4],
      frontArm: [mix(20, 130, swing), mix(60, 150, swing)], backArm: [mix(30, 120, swing), mix(70, 140, swing)], bat: a ? mix(ms > 250 ? -150 : idle, 150, a.what === 'wide' ? 0.12 : swing) : idle,
    };
    if (what === 'runs') {
      Object.assign(pose, { x: 98 + t * this.width * 0.42, ...this.running(now / 52), bat: 80, frontArm: [30, 70], backArm: [-30, 20] });
      this.g.globalAlpha = 1 - t;
      for (let i = 0; i < 3; i++) this.circle(pose.x - 16 - i * 9, GROUND - 3 - i * 2, 3 - i * 0.6, null, this.ink, 1.3);
      this.g.globalAlpha = 1;
    }
    const lost = what === 'win' && this.winner !== this.batting.code;
    if (what === 'six' || (what === 'win' && !lost)) Object.assign(pose, { lean: 0, frontArm: [165, 175], backArm: [-150, -170], bat: 180, y: GROUND - (what === 'win' ? Math.abs(Math.sin(now / 170)) * 16 : 0), ...STAND });
    if ((what === 'wicket' || lost) && t > 0.3) Object.assign(pose, { lean: 26, frontArm: [20, 10], backArm: [10, 5], bat: 12, ...STAND });
    this.person(pose);
  }
  private ball(ms: number, a: Action, t: number, bowlerX: number) {
    const W = this.width, G = GROUND, wide = a.what === 'wide';
    let x: number, y: number, r = 4.6;
    if (ms < 350) { x = bowlerX - 6; y = G - 70; }
    else if (t <= 0) { const f = (ms - 350) / 300; x = mix(W * 0.7, wide ? 70 : 112, f); y = f < 0.55 ? mix(G - 72, G + 2, f / 0.55) : mix(G + 2, wide ? G - 74 : G - 24, (f - 0.55) / 0.45); }
    else if (a.what === 'six') { x = mix(112, W * 0.76, t); y = G - 24 - Math.sin(t * 1.9) * 128; r = 4.6 + t * 7; }
    else if (a.what === 'four') { x = 112 + (W - 92) * t * 1.15; y = G - Math.abs(Math.sin(t * 9)) * 8 * (1 - t); }
    else if (a.how === 'caught') { x = mix(112, W * 0.72 - 20, t); y = G - 24 - Math.sin(t * 2.5) * 96; }
    else if (a.what === 'wicket' || wide) { x = mix(a.what === 'wicket' ? 100 : 70, 10, t); y = mix(a.what === 'wicket' ? G - 18 : G - 74, G - 10, t); }
    else { x = 112 + Math.min(3, a.runs || 0.25) * 85 * t; y = G - Math.abs(Math.sin(t * 8)) * 6 * (1 - t); }
    if (a.what === 'four' && t > 0) for (let i = 0; i < 5; i++) this.line([[x - 14 - i * 17, G - 2 - i * 4], [x - 30 - i * 22, G - 2 - i * 4]], 2, this.css('--four'));
    if (a.what === 'six' && t > 0) for (let i = 1; i < 9; i++) { const p = t - i * 0.045; if (p > 0) this.circle(mix(112, W * 0.76, p), G - 24 - Math.sin(p * 1.9) * 128, 2, this.css('--six'), null); }
    this.circle(x, y, r, '#d92638', this.ink, 1.6);
    this.line([[x - r * 0.5, y - r * 0.6], [x + r * 0.5, y + r * 0.6]], 1.1, '#fff');
  }
  private crackedGlass() {
    const x = this.width * 0.76, y = GROUND - 24 - Math.sin(1.71) * 124;
    for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.2, l = 26 + (i % 3) * 22; this.line([[x + Math.cos(a) * 9, y + Math.sin(a) * 9], [x + Math.cos(a + 0.12) * l * 0.55, y + Math.sin(a + 0.12) * l * 0.55], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 1.6, this.ink); }
  }
  private fireworks(now: number, count: number) {
    const colors = [this.batting.accent, this.bowling.accent, this.css('--six')];
    for (let k = 0; k < count; k++) {
      const grow = (now / 900 + k * 0.37) % 1, x = this.width * (0.2 + 0.17 * k), y = 30 + (k % 2) * 22;
      for (let i = 0; i < 9; i++) { const a = i * 0.698; this.line([[x + Math.cos(a) * grow * 12, y + Math.sin(a) * grow * 12], [x + Math.cos(a) * grow * 25, y + Math.sin(a) * grow * 25]], 2, colors[k % 3]); }
    }
  }
  private trophy(now: number) {
    const { g, width: W } = this, gold = this.css('--six'), x = W * 0.4, y = 96;
    for (let i = 0; i < 46; i++) { g.fillStyle = TEAMS[this.winner].stripes[i % 3]; g.save(); g.translate(((i * 61) % W) + Math.sin(now / 300 + i) * 8, ((now / 9 + i * 37) % (HEIGHT + 20)) - 10); g.rotate(now / 250 + i); g.fillRect(-3, -2, 7, 4); g.restore(); }
    this.circle(x, y, 17, gold); g.fillStyle = gold; g.fillRect(x - 17, y - 20, 34, 18);
    this.line([[x - 18, y - 20], [x + 18, y - 20]], 3, this.ink);
    for (const s of [-1, 1]) this.line([[x + 17 * s, y - 14], [x + 28 * s, y - 10], [x + 15 * s, y + 4]], 2.4, this.ink);
    this.line([[x, y + 17], [x, y + 28]], 5, gold); this.line([[x - 13, y + 30], [x + 13, y + 30]], 5, this.ink);
  }
  private shout(a: Action, now: number, ms: number, t: number) {
    const { g, width: W } = this, look = LOOK[a.what], win = a.what === 'win', loud = win || a.what === 'four' || a.what === 'six' || a.what === 'wicket';
    const pop = this.still ? 1 : t < 0.18 ? mix(0.3, 1.18, t / 0.18) : mix(1.18, 1, (t - 0.18) / 0.12);
    const write = (text: string, y: number, size: number, color: string) => { g.font = `700 ${size}px Kalam`; g.lineWidth = size / 4.5; g.strokeStyle = this.css('--bg'); g.strokeText(text, 0, y); g.fillStyle = color; g.fillText(text, 0, y); };
    g.save(); g.translate(W / 2, win ? 52 : 56); g.rotate(-0.05); g.scale(pop, pop); g.textAlign = 'center'; g.lineJoin = 'round';
    write(a.text, 0, Math.min(win ? 38 : loud ? 44 : 30, (W - 70) / (a.text.length * 0.56)), this.css(look.color));
    if (a.how) write(a.how, 21, 18, this.css('--text'));
    g.restore();
    g.font = '20px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji"'; g.textAlign = 'center';
    g.globalAlpha = clamp((1 - t) * 4 + (win || this.still ? 1 : 0));
    const n = win ? 9 : loud ? 6 : 2;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, row = i >> 1;
      if (win) g.fillText(look.emoji[i % look.emoji.length], (W * (i + 0.7)) / (n + 0.4), HEIGHT - ((now / 16 + i * 47) % HEIGHT));
      else g.fillText(look.emoji[i % look.emoji.length], W / 2 + side * (n > 2 ? 92 + row * 24 : 78), mix(72, 40 + (row % 2) * 24, t * 2.2));
    }
    g.globalAlpha = 1;
  }
}
