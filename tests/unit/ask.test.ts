// A common question must get an answer after any ball, even the very first, with no AI at all.
import { expect, it } from 'vitest';
import { applyBall, newMatch } from '../../src/engine/rules.ts';
import { nextBall } from '../../src/engine/simulator.ts';
import { buildFacts } from '../../src/server/ai/facts.ts';
import { matchFacts } from '../../src/server/ai/match-facts.ts';
import type { Ball } from '../../src/shared/types.ts';

const COMMON = ['Who is winning?', 'What is the projected score?', 'What will the final score be?', 'Who is the top scorer?', 'Who has the most wickets?', 'What happened in the last over?', 'How many sixes?', 'What is the score?', 'What was the last ball?', 'Who is batting?', 'Who is bowling?', 'What is the run rate?', 'How many runs are needed?', 'What is the biggest partnership?', 'Who has the best economy?', 'How many extras?', 'What was the biggest over?', 'What was the last wicket?', 'Which teams are playing?', 'Who will win?', 'score kya hai?', 'स्कोर क्या है?'];
const NEVER = ['Who won the 1983 World Cup?', 'Did Kohli score a century?', 'What is the capital of France?', 'What happens in over 25?'];

it('answers 20 common questions after every ball of 24 matches, and never the trick ones', () => {
  const silent = new Set<string>(), fooled = new Set<string>();
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let match = 0; match < 24; match++) {
    let state = newMatch(match, 0, 10);
    const balls: Ball[] = [];
    for (;;) {
      const facts = buildFacts(state, balls);
      for (const q of COMMON) if (!matchFacts(q, state, facts).length) silent.add(`${q} (innings ${state.innings}, ball ${state.inns.at(-1)!.legal}${state.result ? ', finished' : ''})`);
      for (const q of NEVER) if (matchFacts(q, state, facts).length) fooled.add(q);
      if (state.result) break;
      const next = nextBall(state, random);
      state = applyBall(state, next);
      balls.push({ ...next, seq: state.seq, cycle: state.cycle, totalRuns: next.runs + next.extras } as Ball);
    }
  }
  expect([...silent]).toEqual([]);
  expect([...fooled]).toEqual([]);
});
