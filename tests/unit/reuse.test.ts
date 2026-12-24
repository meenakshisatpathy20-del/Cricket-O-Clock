import { describe, expect, it } from 'vitest';
import type { Ball } from '../../src/shared/types.ts';
process.env.DATABASE_URL ??= 'postgres://unused/unused';
const { dress, remember, reuse } = await import('../../src/server/ai/reuse.ts');

const ball = (o: Partial<Ball>): Ball => ({ type: 'ball', matchId: 'x', seq: 1, cycle: 0, innings: 1, over: 1, ballInOver: 1, batter: 'Tom Hartigan', nonStriker: 'Lachie Boydon', bowler: 'Yash Gillani', runs: 4, extras: 0, totalRuns: 4, extraType: null, isWicket: false, wicketType: null, freeHit: false, zone: 'long-on', angle: 0, distance: 1, ts: 0, commentary: null, commentarySource: null, score: { runs: 16, wickets: 0, overs: '1.0', runRate: 16 }, ...o });
const now = ball({ batter: 'Harry Nashe', bowler: 'Neo Molapi', zone: 'cover', score: { runs: 52, wickets: 3, overs: '5.1', runRate: 10 } });

describe('reusing an AI line', () => {
  it('changes names, short names, place and score together', () => {
    expect(dress({ ball: ball({}), text: 'Hartigan smashes a FOUR off Yash Gillani towards long-on, 16/0! Take a bow, Tom.' }, now)).toBe('Nashe smashes a FOUR off Neo Molapi towards cover, 52/3! Take a bow, Harry.');
  });
  it('keeps the jobs right even when the same two players have swapped places', () => {
    const swapped = ball({ batter: 'Yash Gillani', bowler: 'Tom Hartigan' });
    expect(dress({ ball: ball({}), text: 'Tom Hartigan finds the boundary off Yash Gillani, four!' }, swapped)).toBe('Yash Gillani finds the boundary off Tom Hartigan, four!');
  });
  it('refuses a line that would be wrong for the new ball', () => {
    const line = { ball: ball({}), text: 'Tom Hartigan smashes a FOUR towards long-on.' };
    expect(dress(line, { ...now, runs: 6, totalRuns: 6 })).toBeNull();
    expect(dress(line, { ...now, zone: null })).toBeNull();
    expect(dress({ ball: ball({}), text: 'Tom Hartigan hits a four, and Australia have 16 already.' }, now)).toBeNull();
  });
  it('is not fooled by a special hyphen in a place name', () => {
    expect(dress({ ball: ball({}), text: 'Tom Hartigan hits a four towards long\u2011off.' }, now)).toBeNull();
    expect(dress({ ball: ball({ runs: 6, totalRuns: 6 }), text: 'Tom Hartigan lifts a six over long on.' }, { ...now, runs: 6, totalRuns: 6 })).toBeNull();
  });
  it('only uses a line from the same kind of ball, and not twice in a row', () => {
    remember(ball({}), 'Tom Hartigan hits a four to long-on.');
    const lines = Array.from({ length: 30 }, () => reuse(now)!);
    expect(new Set(lines).size).toBe(30);
    expect([...lines, ...Array.from({ length: 10 }, () => reuse(now)!)]).toContain('Harry Nashe hits a four to cover.');
    expect(reuse({ ...now, runs: 1, totalRuns: 1 })).not.toMatch(/four/i);
  });
});
