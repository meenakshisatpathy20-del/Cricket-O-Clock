// The live match as seen from one seat. A tiny 3D camera: every point on the ground is turned into a place on the screen.
// The ball flies to the angle and distance stored with the real delivery. Players are drawn larger than life so they can be seen.
import type { Ball } from '../shared/types.ts';
import { TEAMS } from '../shared/teams.ts';
import { ALL_SEATS, BATTER_Y, landing, parseSeat, seatPlace } from '../shared/seats.ts';
import { momentOf } from './sketch.ts';

/** Metres: right, towards the batter's end, up. */
export type P3 = [number, number, number];
const WIDE = 75, LONG = 65, BOWLER_Y = -0.24;
const rowHeight = (row: number) => 9 + row * 6;
const ground = (x: number, y: number, up = 0): P3 => [x * WIDE, y * LONG, up];
const FIELD: [number, number][] = [[0.03, 0.42], [-0.35, 0.3], [0.4, 0.2], [0.55, -0.25], [-0.5, -0.3], [0.2, -0.72], [-0.25, -0.75], [0.75, 0.45], [-0.7, 0.5]];
export interface Camera { at: P3; forward: P3; right: P3; up: P3 }

/** Sits in the seat and looks at the middle of the pitch. */
export function cameraAt(seat: string): Camera {
  const s = parseSeat(seat)!, [x, y] = seatPlace(s), at = ground(x, y, rowHeight(s.row) + 3);
  const d = [-at[0], -at[1], 2 - at[2]], n = Math.hypot(d[0], d[1], d[2]), f: P3 = [d[0] / n, d[1] / n, d[2] / n], flat = Math.hypot(f[0], f[1]);
  return { at, forward: f, right: [-f[1] / flat, f[0] / flat, 0], up: [(-f[2] * f[0]) / flat, (-f[2] * f[1]) / flat, flat] };
}
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Right and up from the centre of the view, and how far away the point is. */
export function look(c: Camera, p: P3): { x: number; y: number; depth: number } {
  const d: P3 = [p[0] - c.at[0], p[1] - c.at[1], p[2] - c.at[2]], depth = dot(d, c.forward);
  return { x: dot(d, c.right) / Math.max(depth, 1), y: dot(d, c.up) / Math.max(depth, 1), depth };
}

const HEIGHT = 250, DELIVERY = 650, FLIGHT = 1300;
export class SeatView {
  private g: CanvasRenderingContext2D;
  private width = 390;
  private camera: Camera;
  private ball: Ball | null = null;
  private start = -1e9;
  private frame = 0;
  private batting = TEAMS.IND;
  private bowling = TEAMS.AUS;
  private friends: string[] = [];
  private size: ResizeObserver;
  private theme: MutationObserver;
  constructor(private canvas: HTMLCanvasElement, seat: string) {
    this.g = canvas.getContext('2d')!;
    this.camera = cameraAt(seat);
    this.size = new ResizeObserver(() => { const r = Math.min(devicePixelRatio || 1, 2); this.width = canvas.clientWidth || 390; canvas.width = this.width * r; canvas.height = HEIGHT * r; this.g.setTransform(r, 0, 0, r, 0, 0); this.redraw(); });
    this.theme = new MutationObserver(() => this.redraw());
    this.size.observe(canvas);
    this.theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  destroy() { this.size.disconnect(); this.theme.disconnect(); cancelAnimationFrame(this.frame); }
  setPeople(batting: string, bowling: string, friends: string[]) { this.batting = TEAMS[batting]; this.bowling = TEAMS[bowling]; this.friends = friends; this.redraw(); }
  play(ball: Ball) { this.ball = ball; this.start = matchMedia('(prefers-reduced-motion: reduce)').matches ? -1e9 : performance.now(); this.redraw(); }
  private redraw() { if (!this.frame) this.frame = requestAnimationFrame(this.tick); }
  /** Draws only while something moves, then rests, to save the battery. */
  private tick = (now: number) => { this.frame = 0; this.draw(now); if (now - this.start < DELIVERY + FLIGHT + 500) this.redraw(); };

  private see(p: P3): [number, number, number] {
    const v = look(this.camera, p), zoom = Math.min(this.width, 620) * 0.82;
    return [this.width / 2 + v.x * zoom, HEIGHT * 0.5 - v.y * zoom, zoom / Math.max(v.depth, 1)];
  }
  private shape(points: P3[], fill: string | null, line?: string, width = 1.5) {
    const { g } = this;
    g.beginPath(); points.forEach((p, i) => { const [x, y] = this.see(p); g[i ? 'lineTo' : 'moveTo'](x, y); }); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (line) { g.strokeStyle = line; g.lineWidth = width; g.stroke(); }
  }
  private ring(k: number, ky = k, up = 0): P3[] { return Array.from({ length: 72 }, (_, i) => ground(Math.cos((i / 36) * Math.PI) * k, Math.sin((i / 36) * Math.PI) * ky, up)); }
  private dotAt(x: number, y: number, r: number, fill: string, line: string, width = 1) { const { g } = this; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); if (width) { g.strokeStyle = line; g.lineWidth = width; g.stroke(); } }
  private person(place: P3, shirt: string, ink: string, arms: 'down' | 'up' | 'bat' = 'down') {
    const { g } = this, [x, y, m] = this.see(place), h = 5.2 * m;
    const line = (pts: number[][], w: number, c: string) => { g.beginPath(); pts.forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](x + a * h, y - b * h)); g.lineWidth = w * h; g.strokeStyle = c; g.lineCap = g.lineJoin = 'round'; g.stroke(); };
    g.globalAlpha = 0.2; g.beginPath(); g.ellipse(x, y, h * 0.3, h * 0.08, 0, 0, 7); g.fillStyle = ink; g.fill(); g.globalAlpha = 1;
    line([[-0.13, 0], [0, 0.42], [0.13, 0]], 0.1, ink);
    line([[0, 0.42], [0, 0.74]], 0.27, ink); line([[0, 0.42], [0, 0.74]], 0.2, shirt);
    line(arms === 'up' ? [[-0.24, 1.05], [0, 0.72], [0.24, 1.05]] : [[-0.2, 0.45], [0, 0.72], [0.2, 0.45]], 0.08, shirt);
    if (arms === 'bat') line([[0.2, 0.45], [0.3, 0.05]], 0.1, '#b9853a');
    this.dotAt(x, y - 0.9 * h, 0.13 * h, '#b97a4e', ink, 0.04 * h);
  }

  private draw(now: number) {
    const { g, width: W } = this, css = getComputedStyle(document.documentElement), c = (n: string) => css.getPropertyValue(n).trim();
    const ink = c('--text'), light = document.documentElement.classList.contains('daylight');
    const b = this.ball, ms = now - this.start, hit = b ? Math.max(0, Math.min(1, (ms - DELIVERY) / FLIGHT)) : 0, moment = b ? momentOf(b) : null;
    const party = hit > 0.55 && (moment?.what === 'four' || moment?.what === 'six' || moment?.what === 'wicket');
    const sky = g.createLinearGradient(0, 0, 0, HEIGHT * 0.6);
    sky.addColorStop(0, light ? '#bfe0f7' : '#0b1430'); sky.addColorStop(1, light ? '#f4f9fd' : '#24355c');
    g.fillStyle = sky; g.fillRect(0, 0, W, HEIGHT);
    // The far stands: furthest seats first, so nearer ones cover them.
    const far = ALL_SEATS.map((s, i) => { const [x, y] = seatPlace(s), p = ground(x, y, rowHeight(s.row)); return { p, i, depth: look(this.camera, p).depth }; }).filter((s) => s.depth > 45).sort((a, z) => z.depth - a.depth);
    const steps = this.ring(1.09);
    for (let i = 0; i < 72; i++) { const a = steps[i], z = steps[(i + 1) % 72]; if (look(this.camera, a).depth < 40) continue; const back = (p: P3): P3 => [p[0] * 1.32, p[1] * 1.32, 31]; this.shape([a, z, back(z), back(a)], light ? '#d5dce7' : '#1a2540'); this.shape([a, z, [z[0], z[1], 6], [a[0], a[1], 6]], i % 2 ? this.batting.accent : this.bowling.accent); }
    const colours = [this.batting.accent, this.bowling.accent, this.batting.stripes[0], this.batting.stripes[2]];
    for (const s of far) { const [x, y, m] = this.see(s.p); this.dotAt(x, y - (party ? Math.abs(Math.sin(now / 110 + s.i)) * 2 * m : 0), 1.55 * m, colours[(s.i * 5) % 4], ink, 0.6); }
    this.shape(this.ring(1.06), light ? '#8fc79d' : '#103726'); this.shape(this.ring(1), c('--turf'), '#fff', 3);
    this.shape(this.ring(0.52, 0.58), null, light ? 'rgba(20,27,43,.35)' : 'rgba(255,255,255,.35)');
    this.shape([ground(-0.045, -0.3), ground(0.045, -0.3), ground(0.045, 0.32), ground(-0.045, 0.32)], light ? '#e2cd9a' : '#a98f5c', ink, 1);
    // People, furthest first.
    const out = moment?.what === 'wicket' && hit > 0.15, broken = out && b!.wicketType !== 'caught' && b!.wicketType !== 'lbw';
    const people: [P3, string, 'down' | 'up' | 'bat'][] = [...FIELD.map(([x, y]): [P3, string, 'down' | 'up'] => [ground(x, y), this.bowling.accent, out ? 'up' : 'down']),
      [ground(0.05, BATTER_Y), this.batting.accent, moment?.what === 'six' && hit > 0.5 ? 'up' : 'bat'], [ground(-0.07, BOWLER_Y), this.batting.accent, 'bat'],
      [ground(0.02, ms < DELIVERY ? -0.42 + 0.2 * Math.min(1, ms / 300) : -0.2), this.bowling.accent, out || ms < DELIVERY ? 'up' : 'down'], [ground(0.06, -0.36), '#f8fafc', moment?.what === 'six' && hit > 0.5 ? 'up' : 'down']];
    for (const y of [BOWLER_Y, BATTER_Y]) for (const i of [-1, 0, 1]) { const flat = broken && y === BATTER_Y; const [x1, y1, m] = this.see(ground(i * 0.008, y)), [x2, y2] = this.see(ground(i * (flat ? 0.05 : 0.008), y, flat ? 1.4 : 2.6)); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineWidth = Math.max(1.2, 0.35 * m); g.strokeStyle = flat ? c('--wicket') : '#7a4f16'; g.stroke(); }
    people.sort((a, z) => look(this.camera, z[0]).depth - look(this.camera, a[0]).depth).forEach(([p, shirt, arms]) => this.person(p, shirt, ink, arms));
    if (b && ms < 1e8) this.flight(b, ms, hit, moment!.what === 'six', c(moment!.what === 'four' ? '--four' : '--six'), ink);
    if (moment && hit > 0.6) { g.font = '700 34px Kalam'; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = c('--bg'); g.strokeText(moment.text, W / 2, 40); g.fillStyle = c(moment.what === 'wicket' ? '--wicket' : moment.what === 'six' ? '--six' : moment.what === 'four' ? '--four' : '--text'); g.fillText(moment.text, W / 2, 40); }
    this.neighbours(party ? now : 0, ink, c('--surface'));
  }
  private flight(b: Ball, ms: number, hit: number, six: boolean, trail: string, ink: string) {
    const end = landing(b), up = (t: number) => (six ? Math.sin(t * Math.PI * 0.9) * 34 + 10 * t : b.wicketType === 'caught' ? Math.sin(t * Math.PI) * 24 + 1 : Math.abs(Math.sin(t * 8)) * 2 * (1 - t));
    const spot = (t: number): P3 => (end ? ground(end[0] * t, BATTER_Y + (end[1] - BATTER_Y) * t, up(t)) : ground(0, BATTER_Y + 0.1 * t, 0.5));
    if (ms < DELIVERY) { const t = Math.max(0, (ms - 250) / (DELIVERY - 250)); const [x, y, m] = this.see(ground(0, BOWLER_Y + (BATTER_Y - BOWLER_Y) * t, t < 0.7 ? 5.5 * (1 - t / 0.7) : (t - 0.7) * 6)); if (ms > 200) this.dotAt(x, y, Math.max(2.5, 0.7 * m), '#d92638', ink, 1); return; }
    const t = 1 - (1 - hit) ** 1.6;
    if (end && (six || b.runs === 4)) for (let i = 1; i < 14; i++) { const q = t - i * 0.03; if (q > 0) { const [x, y] = this.see(spot(q)); this.dotAt(x, y, 2, trail, ink, 0); } }
    const [x, y, m] = this.see(spot(t));
    this.dotAt(x, y, Math.max(3, 0.8 * m), '#d92638', ink, 1);
  }
  /** Fans, and marked bots, sitting in the same stand, seen from behind. Empty places stay empty. */
  private neighbours(cheer: number, ink: string, paper: string) {
    const { g, width: W } = this;
    this.friends.slice(0, 4).forEach((name, i, all) => {
      const x = (W * (i + 0.5)) / Math.max(all.length, 2) + (all.length === 1 ? W * 0.2 : 0), y = HEIGHT - 20 - (cheer ? Math.abs(Math.sin(cheer / 130 + i)) * 7 : 0), shirt = i % 2 ? this.bowling.accent : this.batting.accent;
      g.beginPath(); g.ellipse(x, y + 32, 30, 24, 0, Math.PI, 0); g.fillStyle = shirt; g.fill(); g.strokeStyle = ink; g.lineWidth = 1.8; g.stroke();
      if (cheer) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * 22, y + 16); g.lineTo(x + s * 32, y - 18); g.lineWidth = 7; g.lineCap = 'round'; g.strokeStyle = ink; g.stroke(); g.lineWidth = 4; g.strokeStyle = '#b97a4e'; g.stroke(); }
      this.dotAt(x, y - 4, 13, '#2b1d16', ink, 1.8);
      g.font = '700 12px "Plus Jakarta Sans", sans-serif'; g.textAlign = 'center';
      const label = name.length > 14 ? `${name.slice(0, 13)}…` : name, w = g.measureText(label).width + 10;
      g.fillStyle = paper; g.fillRect(x - w / 2, HEIGHT - 17, w, 17); g.fillStyle = ink; g.fillText(label, x, HEIGHT - 5);
    });
  }
}
