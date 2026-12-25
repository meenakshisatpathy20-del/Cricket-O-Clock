// The AI service answers, but with rubbish. Every fan must still get a true answer or an honest "I can't know".
import { beforeEach, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.DATABASE_URL ??= 'postgres://unused/unused'; Object.assign(process.env, { AI_API_KEY: 'x', AI_PROVIDER: 'openai', AI_MODEL: 'm', AI_BASE_URL: 'http://ai.invalid' }); });
import { askMatch } from '../../src/server/ai/ask.ts';
import { buildFacts } from '../../src/server/ai/facts.ts';
import { isAbusive } from '../../src/server/ai/moderation.ts';
import { applyBall, newMatch } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
import type { Ball } from '../../src/shared/types.ts';

let state = newMatch(0, 0, 10); const balls: Ball[] = [];
for (let i = 0; i < 20; i++) { const f = nextBall(state, () => 0.3); state = applyBall(state, f); balls.push({ ...f, type: 'ball', matchId: 'x', seq: state.seq, cycle: 0, totalRuns: f.runs + f.extras, ts: 0 } as Ball); }
const facts = buildFacts(state, balls), top = facts.find((f) => f.id === 'top_scorer')!.text;
const says = (content: unknown) => () => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
let reply: () => Response;
beforeEach(() => { vi.stubGlobal('fetch', async () => reply()); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

it.each<[string, () => Response]>([
  ['not JSON at all', () => new Response('<html>Bad gateway</html>')], ['an empty reply', () => new Response('')], ['no choices', () => new Response('{}')], ['half a sentence', says('{"answerable": tr')],
  ['the wrong types', says('{"answerable":true,"factIds":7,"answer":["a"]}')], ['facts that do not exist', says('{"answerable":true,"factIds":["made_up"],"answer":"He has 900 runs."}')], ['a null', says(null)], ['a server error', () => new Response('oops', { status: 500 })],
  ['a wrong score', says('{"answerable":true,"factIds":["top_scorer"],"answer":"He has 777 runs."}')], ['a real player', says('{"answerable":true,"factIds":["top_scorer"],"answer":"The top scorer is Virat Kohli."}')],
])('Ask survives %s', async (_, broken) => {
  reply = broken;
  expect(await askMatch('Who is the top scorer?', state, facts)).toMatchObject({ answered: true, answer: top, source: 'facts' });
  expect(await askMatch('Who is the best singer in the crowd?', state, facts)).toMatchObject({ answered: false });
});
it.each<[string, () => Response]>([['rubbish', () => new Response('<html>')], ['a word instead of true or false', says('{"block":"maybe"}')], ['nothing', says('')]])('chat still follows the word rules when the AI says %s', async (name, broken) => {
  reply = broken;
  expect(await isAbusive(`you are an idiot ${name}`)).toBe(true);
  expect(await isAbusive(`lovely shot ${name}`)).toBe(false);
});
