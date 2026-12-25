// Background fans, so a ground with one visitor still feels like a ground. Every one of them has "(bot)" in its name,
// gives up its seat to a real fan, never appears in the prediction ranks, and stays quiet while people are talking.
import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import type { Ball, Bucket, MatchState } from '../shared/types.ts';
import { nextOver } from '../engine/predictions.ts';
import { STANDS } from '../shared/seats.ts';
import { TEAMS } from '../shared/teams.ts';
import { publish } from './bus.ts';
import { config } from './config.ts';
import { addBots, botFans, clearOldBotPicks, lastChatAt, saveChat, savePrediction, takeSeat } from './store.ts';

const MATCH = 'demo', QUIET_MS = 45_000;
const NAMES = ['Asha', 'Ravi', 'Meera', 'Kabir', 'Tara', 'Dev', 'Nila', 'Omar', 'Zoya', 'Leo', 'Farah', 'Arjun', 'Ines', 'Sam', 'Priya', 'Theo', 'Lakshmi', 'Jonah', 'Rehan', 'Mina'].slice(0, config.bots);
type Bot = Awaited<ReturnType<typeof botFans>>[number];
let bots: Bot[] = [];
const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
/** Spread around the ground: one or two in every stand, and no two in the same seat. */
export const homeSeat = (i: number) => `${STANDS[i % 12]}${1 + ((i * 3) % 4)}-${1 + ((i * 5) % 7)}`;

export async function startBots() {
  if (!NAMES.length) return;
  const teams = Object.keys(TEAMS);
  // Nobody knows this password, so nobody can log in as a bot.
  const passwordHash = await hash(randomUUID());
  await addBots(NAMES.map((name, i) => ({ email: `bot-${i + 1}@bots.invalid`, name: `${name} (bot)`, passwordHash, role: 'bot' as const, shirt: `${teams[i % teams.length]}-${(i * 17 + 7) % 100}` })));
  bots = await botFans(NAMES.length);
  await sit();
}

async function sit() {
  for (const [i, bot] of bots.entries()) if (await takeSeat(MATCH, bot.id, homeSeat(i), true)) await publish('event', { type: 'seat', matchId: MATCH, seat: homeSeat(i), userId: bot.id, name: bot.name, bot: true });
}

/** Runs only on the server that bowled the ball, so two servers never double what the bots do. */
export async function botsReact(ball: Ball, state: MatchState, overStarted: boolean) {
  if (!bots.length || ball.matchId !== MATCH) return;
  if (overStarted) {
    if (ball.innings === 1 && ball.over === 1) { await clearOldBotPicks(MATCH, ball.cycle); await sit(); }
    const next = nextOver(state), choices: Bucket[] = ['0-5', '6-10', '6-10', '11+'];
    for (const bot of bots) if (Math.random() < 0.6) await savePrediction(MATCH, bot.id, next.innings as 1 | 2, next.over, any(choices), next.cycle);
  }
  const line = shout(ball, overStarted);
  if (!line || Date.now() - await lastChatAt(MATCH) < QUIET_MS) return;
  const bot = any(bots), message = await saveChat(MATCH, bot, line);
  if (message) await publish('event', { type: 'chat', ...message });
}

export function shout(b: Ball, overStarted: boolean): string | null {
  if (b.isWicket) return any([`${b.batter} has to go! Big wicket.`, `Out! That could change this match.`, `${b.score.wickets} down now. Nervous times.`]);
  if (b.runs === 6) return any([`What a hit, ${b.batter}!`, 'SIX! I nearly caught that one.', `${b.batter} is seeing it like a football.`]);
  if (b.runs === 4) return any(['Shot! All the way for four.', `${b.batter} makes it look easy.`, 'Four! Up go the flags.']);
  return overStarted ? any([`${b.score.runs} for ${b.score.wickets}. Who is ahead here?`, `${b.bowler} to bowl. I fancy a wicket this over.`, 'New over. What did you predict?']) : null;
}
