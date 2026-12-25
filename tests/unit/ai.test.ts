import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.DATABASE_URL ??= 'postgres://unused/unused'; delete process.env.AI_API_KEY; });
import { checkCommentary, findInvention, misusedNumber, rolesMixed } from '../../src/server/ai/check.ts';
import { matchFacts } from '../../src/server/ai/match-facts.ts';
import { buildFacts } from '../../src/server/ai/facts.ts';
import { readFileSync } from 'node:fs';
import { looksAbusive } from '../../src/server/ai/local-model.ts';
import { locallyAbusive } from '../../src/server/ai/moderation.ts';
import { templateLine } from '../../src/server/ai/templates.ts';
import { applyBall, currentInnings, newMatch } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
import type { BallFacts } from '../../src/shared/types.ts';
import { TEAMS } from '../../src/shared/teams.ts';
import { ABUSE, FINE } from '../../src/server/ai/moderation-examples.ts';

const ball: BallFacts = { innings: 1, over: 5, ballInOver: 3, batter: 'Kabir Sethia', nonStriker: 'Dev Malhani', bowler: 'Jai Walkerby', runs: 4, extras: 0, extraType: null, isWicket: false, wicketType: null, freeHit: false, zone: 'cover', angle: 50, distance: 1 };
const facts = JSON.stringify({ batter: ball.batter, bowler: ball.bowler, runsOffBat: 4, place: ball.zone, scoreAfter: '45/2' });

describe('look-alike characters', () => {
  // The ball went to cover, so every one of these places and numbers is wrong, however it is typed.
  it.each(['long\u2011off', 'long\u2013off', 'long\u00a0off', 'mid\u2212wicket', 'mid\u00adwicket', 'mid\u200bwicket', 'fine\u00a0leg', 'cover, now on \uff15\uff10', 'cover, now on \u0665\u0660', 'cover, now on \u096b\u0966'])('can not hide a wrong place or number: %j', (place) => {
    expect(checkCommentary(`Kabir Sethia hits four past ${place}!`, ball, facts)).not.toBeNull();
  });
  it('leaves honest punctuation alone', () => {
    expect(checkCommentary('Four \u2013 what a shot from Kabir Sethia, through cover!', ball, facts)).toBeNull();
    expect(checkCommentary('Four\u2014Kabir Sethia finds cover\u2026 lovely!', ball, facts)).toBeNull();
  });
});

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

describe('a right number used for the wrong thing', () => {
  const over = 'Over 1 of innings 1 gave 7 runs and 0 wickets.', top = 'The top scorer of the match is Kabir Sethia with 45 off 23 balls (3 fours, 1 six).';
  // The first one is real: the live site said it, and the older check let it through because the over's own number is 1.
  it.each([['The first over of the match yielded just 1 run.', over], ['Over 1 went for one run.', over], ['Over 1 gave 7 wickets!', over], ['He has 3 sixes.', top], ['He faced 45 balls.', 'He faced 23 balls and hit 45 runs.']])('refuses: %s', (text, facts) => expect(misusedNumber(text, facts)).not.toBeNull());
  it.each([['The first over gave seven runs.', over], ['Over 1 went for 7 runs with 0 wickets.', over], ['Kabir Sethia leads with 45 runs from 23 deliveries, including three fours and one six!', top], ['There have been nine fours so far.', 'The match has had 9 fours and 1 six so far.'], ['They need 54 more runs from 33 balls.', 'Pakistan need 54 runs from 33 balls to win.'], ['They are 45/2 after 6.3 overs.', 'India are 45/2 after 6.3 overs, at 6.92 runs an over.']])('allows: %s', (text, facts) => expect(misusedNumber(text, facts)).toBeNull());
});

describe('moderation without AI', () => {
  it.each(ABUSE)('blocks: %s', (t) => expect(locallyAbusive(t)).toBe(true));
  it.each(FINE)('allows: %s', (t) => expect(locallyAbusive(t)).toBe(false));
});

it('without the AI, our small model catches most new insults and lets cricket talk through', () => {
  // The model has never seen these. The numbers are what it really scores; a change that makes it worse fails here.
  const { abuse, fine } = JSON.parse(readFileSync(new URL('../unseen-chat.json', import.meta.url), 'utf8')) as { abuse: string[]; fine: string[] };
  const blocked = (t: string) => locallyAbusive(t) || looksAbusive(t);
  expect(abuse.filter(blocked).length).toBeGreaterThanOrEqual(39);
  expect(fine.filter(blocked).length).toBeLessThanOrEqual(1);
});

describe('who did what', () => {
  // Real lines from a real model. Every name and number in the first group is in the data, but in the wrong job.
  const b = (o: Partial<BallFacts>): BallFacts => ({ innings: 1, over: 1, ballInOver: 1, batter: 'Lachie Boydon', nonStriker: 'Tom Hartigan', bowler: 'Vivaan Nairo', runs: 0, extras: 0, extraType: null, isWicket: false, wicketType: null, freeHit: false, zone: null, angle: null, distance: null, ...o });
  const out = (wicketType: BallFacts['wicketType']) => b({ isWicket: true, wicketType });
  it.each<[string, BallFacts]>([
    ['Vivaan Nairo hits a FOUR to point off Lachie Boydon.', b({ runs: 4 })], ['Vivaan Nairo sends Lachie Boydon a boundary towards point, four runs.', b({ runs: 4 })], ['Vivaan Nairo scores 2 runs towards fine leg.', b({ runs: 2 })],
    ['Lachie Boydon\'s delivery was wide, adding a run.', b({ extras: 1, extraType: 'wide' })], ['A crisp two off Boydon.', b({ runs: 2 })], ['Lachie Boydon is out stumped by Vivaan Nairo.', out('stumped')], ['Lachie Boydon is out caught towards long-on by Nairo.', out('caught')],
  ])('refuses: %s', (text, ball) => expect(rolesMixed(text, ball)).not.toBeNull());
  it.each<[string, BallFacts]>([
    ['Lachie Boydon hits a FOUR to point off Vivaan Nairo.', b({ runs: 4 })], ['Nairo to Boydon, and that is a single.', b({ runs: 1 })], ['Vivaan Nairo sends down a dot to Boydon.', b({})],
    ['Boydon is bowled by Nairo!', out('bowled')], ['Nairo takes the wicket, Boydon caught!', out('caught')], ['Four off the bat of Boydon!', b({ runs: 4 })],
  ])('allows: %s', (text, ball) => expect(rolesMixed(text, ball)).toBeNull());
});

it('lets four byes be called four byes, but not a four', () => {
  const ball: BallFacts = { innings: 1, over: 1, ballInOver: 1, batter: 'Lachie Boydon', nonStriker: 'Tom Hartigan', bowler: 'Zubin Dastoor', runs: 0, extras: 4, extraType: 'bye', isWicket: false, wicketType: null, freeHit: false, zone: null, angle: null, distance: null };
  const facts = 'Bowler Zubin Dastoor to batter Lachie Boydon. Result: 4 byes, not off the bat.';
  expect(checkCommentary('Lachie Boydon sees four byes run away.', ball, facts)).toBeNull();
  expect(checkCommentary('Lachie Boydon hits a four!', ball, facts)).toBe('claims a four');
});

describe('Ask without AI', () => {
  let s = newMatch(0, 0, 10);
  for (let i = 0; i < 90 && !s.result; i++) s = applyBall(s, nextBall(s, () => 0.42 + (i % 7) * 0.05));
  const fs = buildFacts(s, []);
  const ids = (q: string) => matchFacts(q, s, fs).map((f) => f.id);
  it('adds up the last few overs, and names the squads', () => {
    const inn = currentInnings(s), done = Math.floor(inn.legal / 6), text = (q: string) => matchFacts(q, s, fs).map((f) => f.text).join(' ');
    if (done >= 3) expect(text('Runs in last 3 overs?')).toContain(`made ${inn.overs.slice(done - 3, done).reduce((a, o) => a + o.runs, 0)} run`);
    else expect(ids('Runs in last 3 overs?')).toEqual([`inn${s.innings}_total`]);
    expect(ids('Runs in the last 40 overs?')).toEqual([]);
    expect(ids(`Who is in the ${TEAMS[s.inns[0].team].name} squad?`)).toEqual([`squad_${s.inns[0].team}`]);
  });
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
    // A squad has a player called Will.
    for (const q of ['Who will win?', 'who will win', 'कौन जीत रहा है?']) expect(ids(q), q).toEqual([s.result ? 'result' : 'winner']);
    expect(matchFacts('What was the last ball?', s, [{ id: 'last_ball', text: '' }])).toHaveLength(1);
    expect(ids('स्कोर क्या है?')).toEqual(['score']);
    expect(ids('सबसे ज्यादा विकेट किसने लिए?')).toEqual(['best_bowler']);
  });
  it.each(['who won the toss', 'who is the captain', 'What did Virat Kohli eat for breakfast?', 'Who won the 1983 World Cup?', 'What is the capital of France?', 'What is the weather?', 'How many runs did Rohit Sharma score?', 'Tell me a joke'])('refuses: %s', (q) => expect(ids(q)).toEqual([]));
  it('has a current innings', () => expect(currentInnings(s).runs).toBeGreaterThan(0));
});
