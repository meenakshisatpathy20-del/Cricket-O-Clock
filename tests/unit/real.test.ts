import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { addUp, lineFor, winnerOf, type RealBall, type RealMatch } from '../../src/engine/real.ts';
const folder = new URL('../../public/finals/', import.meta.url), read = (f: string) => JSON.parse(readFileSync(new URL(f, folder), 'utf8'));
const finals: RealMatch[] = readdirSync(folder).filter((f) => f !== 'list.json').map(read);

it('has 19 real finals, and adding up the balls gives the official result of each', () => {
  expect(finals).toHaveLength(19);
  for (const m of finals) expect(`${m.id} ${winnerOf(m)}`).toBe(`${m.id} ${m.official}`);
});
it('runs off the bat, extras, wickets and balls all agree with each other', () => {
  for (const m of finals) for (const i of m.innings) {
    const c = addUp(i.balls), sum = (a: number[]) => a.reduce((x, y) => x + y, 0), extras = sum(i.balls.map((b) => (b.wide ?? 0) + (b.noball ?? 0) + (b.bye ?? 0) + (b.legbye ?? 0) + (b.penalty ?? 0)));
    expect(sum(c.batters.map((b) => b.runs)) + extras).toBe(c.runs);
    expect(sum(c.overs)).toBe(c.runs);
    expect(sum(c.bowlers.map((b) => b.legal))).toBe(c.legal);
    expect(c.batters.filter((b) => b.out && b.out !== 'retired hurt').length).toBe(c.wickets);
    expect(c.wickets).toBeLessThanOrEqual(10); expect(c.legal).toBeLessThanOrEqual(120);
  }
});
it('knows the odd rules', () => {
  const b = (o: Partial<RealBall>): RealBall => ({ over: 1, batter: 'A', nonStriker: 'B', bowler: 'C', bat: 0, ...o });
  expect(addUp([b({ bat: 4, ran: true })]).batters[0]).toMatchObject({ runs: 4, fours: 0 });
  expect(addUp([b({ outs: [{ who: 'B', how: 'run out' }] })])).toMatchObject({ wickets: 1, bowlers: [{ wickets: 0 }] });
  expect(addUp([b({ outs: [{ who: 'A', how: 'retired hurt' }] })]).wickets).toBe(0);
  expect(addUp([b({ wide: 5 })])).toMatchObject({ runs: 5, legal: 0, batters: [{ balls: 0 }, {}], bowlers: [{ runs: 5 }] });
  expect(addUp([b({ legbye: 1 })])).toMatchObject({ runs: 1, legal: 1, bowlers: [{ runs: 0 }] });
  expect(lineFor(b({ outs: [{ who: 'A', how: 'caught' }] }))).toBe('C to A: OUT! A, caught');
});
