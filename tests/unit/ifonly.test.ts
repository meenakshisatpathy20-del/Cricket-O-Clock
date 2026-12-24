import { expect, it } from 'vitest';
import { before, change, playOn } from '../../src/engine/ifonly.ts';
import { applyBall, newMatch } from '../../src/engine/rules.ts';
import { swing } from '../../src/engine/ifonly.ts';
import { nextBall } from '../../src/engine/simulator.ts';

const seeded = (n: number) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
function match(seed: number) {
  const rng = seeded(seed), balls = [], states = [newMatch(seed, 0, 10)];
  while (!states.at(-1)!.result) { const b = nextBall(states.at(-1)!, rng); states.push(applyBall(states.at(-1)!, b)); balls.push({ ...b, seq: states.at(-1)!.seq }); }
  return { balls, states };
}
it('rebuilds the exact moment before any ball, and leaves the real match untouched', () => {
  const { balls, states } = match(5), copy = JSON.stringify(balls);
  for (let seq = 2; seq <= balls.length; seq += 9) {
    const at = before({ cycle: 5, startSeq: 0, maxOvers: 10 }, balls, seq);
    if (!states[seq - 1].inns[states[seq - 1].innings - 1].closed) expect(at).toEqual(states[seq - 1]);
    playOn(at, balls[seq - 1], 0, 3);
  }
  expect(JSON.stringify(balls)).toBe(copy);
});
it('says a six helps the batting side win and a wicket hurts it', () => {
  let better = 0, worse = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { balls } = match(seed), seq = Math.floor(balls.length * 0.75), at = before({ cycle: seed, startSeq: 0, maxOvers: 10 }, balls, seq);
    const [six, dot, wicket] = (['6', '0', 'wicket'] as const).map((o) => playOn(at, change(at, o), 0, 1000).wins);
    if (six > dot) better++; if (wicket < dot) worse++;
  }
  expect([better, worse]).toEqual([6, 6]);
});
it('plays the same futures each time it is asked, and nothing changes if the ball does not', () => {
  const { balls } = match(9), at = before({ cycle: 9, startSeq: 0, maxOvers: 10 }, balls, 40);
  expect(playOn(at, balls[39], 0, 100)).toEqual(playOn(at, balls[39], 0, 100));
});
it('is quick enough for a phone', () => {
  const { balls } = match(3), at = before({ cycle: 3, startSeq: 0, maxOvers: 10 }, balls, 5), t = performance.now();
  playOn(at, balls[4], 0, 1000);
  console.log(`1,000 futures: ${Math.round(performance.now() - t)} ms`);
  expect(performance.now() - t).toBeLessThan(3000);
});
it('turns timing into a shot, the same for early and late, and nobody is bowled off a free hit', () => {
  expect([0, 40, 41, -90, 150, -230, 300].map((ms) => swing(ms, false))).toEqual(['6', '6', '4', '4', '1', '0', 'wicket']);
  expect(swing(null, false)).toBe('wicket');
  expect(swing(null, true)).toBe('0');
});
