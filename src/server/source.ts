// Where balls come from. This is the only place that knows the match is simulated.
// To use real cricket, write another BallSource that turns a data provider's feed into BallFacts and export it here.
// Saving, sending, predictions, the scorecard and the AI only ever see BallFacts, so none of them would change.
import { nextBall, type Outcome } from '../engine/simulator.ts';
import type { BallFacts, MatchState } from '../shared/types.ts';

export interface BallSource {
  name: string;
  simulated: boolean;
  /** The next ball after `state`, or null if it hasn't been bowled yet. `forced` is the admin's test tool. */
  next(state: MatchState, forced?: Outcome): BallFacts | null | Promise<BallFacts | null>;
}

const simulator: BallSource = { name: 'Built-in simulator', simulated: true, next: (state, forced) => nextBall(state, Math.random, forced) };
export const source: BallSource = simulator;
