import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.DATABASE_URL ??= 'postgres://unused/unused'; delete process.env.AI_API_KEY; });
import { checkCommentary, findInvention } from '../../src/server/ai/check.ts';
import { matchFacts } from '../../src/server/ai/match-facts.ts';
import { buildFacts } from '../../src/server/ai/facts.ts';
import { locallyAbusive } from '../../src/server/ai/moderation.ts';
import { templateLine } from '../../src/server/ai/templates.ts';
import { applyBall, currentInnings, newMatch } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
import type { BallFacts } from '../../src/shared/types.ts';
import { ABUSE, FINE } from '../../src/server/ai/moderation-examples.ts';

const ball: BallFacts = { innings: 1, over: 5, ballInOver: 3, batter: 'Kabir Sethia', nonStriker: 'Dev Malhani', bowler: 'Jai Walkerby', runs: 4, extras: 0, extraType: null, isWicket: false, wicketType: null, freeHit: false, zone: 'cover', angle: 50, distance: 1 };
const facts = JSON.stringify({ batter: ball.batter, bowler: ball.bowler, runsOffBat: 4, place: ball.zone, scoreAfter: '45/2' });

describe('commentary check', () => {
  it.each([
    ['Kabir Sethia finds the cover boundary for four!', null],
    ['Lovely! Sethia pierces cover for four, 45/2 now.', null],
    ['Kabir Sethia races to 50 with a four!', 'number 50'],
    ['Fifty up for Sethia with that four!', 'number 50'],
    ['Dev Malhanix smashes it for six!', 'number 6'],
    ['Rafi Ahmedin finds the rope for four', 'name Rafi Ahmedin'],
    ['OUT! Kabir Sethia departs', 'claims a wicket'],
    ['Four through midwicket from Sethia', 'wrong place midwicket'],
    ['A hat-trick of fours for Sethia!', 'invents history'],
    ['Virat Kohli would love that four', 'unknown name Kohli'],
    ['Four, and that gets Sethia off the mark', 'invents history'],
    ['Bowled by Walkerby, and Sethia finds four', 'wrong dismissal'],
    ['Sethia is up and running for 45 with that', 'unclear score'],
    ['Sethia finds the gap at cover', 'misses the four'],
    ['Result: FOUR towards cover, Kabir Sethia', 'copies our labels'],
    ['A short ball, and Sethia hits it for four', 'invents a delivery or shot'],
    ['Walkerby bowls Sethia, four to cover', 'claims a wicket'],
    ['A yorker, but Sethia digs out four', 'invents a delivery or shot'],
  ])('%s', (text, problem) => expect(checkCommentary(text, ball, facts)).toBe(problem));
  it('accepts every built-in line in 40 matches', () => {
    for (let m = 0; m < 40; m++) {
      let s = newMatch(m, 0, 10);
      while (!s.result) {
        const b = nextBall(s); s = applyBall(s, b);
        expect(checkCommentary(templateLine(b), b, JSON.stringify(b)), templateLine(b)).toBeNull();
      }
    }
  });
});
it('spots a number that is not in the facts', () => expect(findInvention('He has 46 runs', 'He has 45 runs')).toBe('number 46'));

describe('moderation without AI', () => {
  it.each(ABUSE)('blocks: %s', (t) => expect(locallyAbusive(t)).toBe(true));
  it.each(FINE)('allows: %s', (t) => expect(locallyAbusive(t)).toBe(false));
});

describe('Ask without AI', () => {
  let s = newMatch(0, 0, 10);
  for (let i = 0; i < 90 && !s.result; i++) s = applyBall(s, nextBall(s, () => 0.42 + (i % 7) * 0.05));
  const fs = buildFacts(s, []);
  const ids = (q: string) => matchFacts(q, s, fs).map((f) => f.id);
  it('finds the right fact', () => {
    expect(ids('Who is the top scorer?')).toEqual(['top_scorer']);
    expect(ids('who has the most wickets')).toEqual(['best_bowler']);
    expect(ids('What is the score?')).toEqual(['score']);
    expect(ids('How many runs came in over 2?')).toEqual([`inn${s.innings}_over2`]);
    const p = s.inns[0].batters[0].name;
    expect(ids(`How many runs did ${p} score?`)).toEqual(['inn1_bat1']);
    const best = Math.max(...s.inns.flatMap((i) => i.batters.map((b) => b.runs)));
    expect(fs.find((f) => f.id === 'top_scorer')!.text).toContain(String(best));
  });
  it('answers what was asked, not something nearby', () => {
    expect(ids('who scored the most?')).toEqual(['top_scorer']);
    expect(ids('who hit the most sixes')).toEqual(['most_sixes']);
    expect(ids('who is bowling?')).toEqual(['bowling_now']);
    expect(ids('who bowled the last over')).toEqual(['last_over']);
    expect(ids('how did the last batter get out')).toEqual([`inn${s.innings}_last_wicket`]);
    expect(ids('how many overs are left')).toEqual([s.result ? 'result' : 'chase']);
    expect(ids(`what did ${s.inns[0].team === 'AUS' ? 'Australia' : 'India'} score`)).toEqual(['inn1_total']);
    expect(ids('kaun jeet raha hai')).toEqual([s.result ? 'result' : 'winner']);
    expect(ids('what did Sri Lanka score')).toEqual([]);
  });
  it.each(['who won the toss', 'who is the captain', 'What did Virat Kohli eat for breakfast?', 'Who won the 1983 World Cup?', 'What is the capital of France?', 'What is the weather?', 'How many runs did Rohit Sharma score?', 'Tell me a joke'])('refuses: %s', (q) => expect(ids(q)).toEqual([]));
  it('has a current innings', () => expect(currentInnings(s).runs).toBeGreaterThan(0));
});
