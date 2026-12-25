import { boolean, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import type { Highlight, MatchState } from '../../shared/types.ts';

const when = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['fan', 'admin', 'bot'] }).notNull().default('fan'),
  /** Colours and number, like "IND-18". */
  shirt: text('shirt'),
  createdAt: when('created_at').notNull().defaultNow(),
});

export const matches = pgTable('matches', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  /** Changes only if this match's history is ever wiped, so a client can tell its old seq is meaningless. */
  streamId: uuid('stream_id').notNull().defaultRandom(),
  /** A quick copy of the score. The balls table is the truth; /verify rebuilds one from the other. */
  state: jsonb('state').$type<MatchState>().notNull(),
  lastSeq: integer('last_seq').notNull().default(0),
  lastBallAt: when('last_ball_at'),
});

export const balls = pgTable('balls', {
  matchId: text('match_id').notNull().references(() => matches.id),
  seq: integer('seq').notNull(),
  cycle: integer('cycle').notNull(),
  innings: integer('innings').$type<1 | 2>().notNull(),
  over: integer('over').notNull(),
  ballInOver: integer('ball_in_over').notNull(),
  batter: text('batter').notNull(),
  nonStriker: text('non_striker').notNull(),
  bowler: text('bowler').notNull(),
  runs: integer('runs').notNull(),
  extras: integer('extras').notNull(),
  extraType: text('extra_type', { enum: ['wide', 'noball', 'bye', 'legbye'] }),
  isWicket: boolean('is_wicket').notNull(),
  wicketType: text('wicket_type', { enum: ['bowled', 'caught', 'lbw', 'run out', 'stumped'] }),
  freeHit: boolean('free_hit').notNull(),
  zone: text('zone'),
  angle: integer('angle'),
  distance: real('distance'),
  scoreRuns: integer('score_runs').notNull(),
  scoreWickets: integer('score_wickets').notNull(),
  scoreLegal: integer('score_legal').notNull(),
  commentary: text('commentary'),
  commentarySource: text('commentary_source', { enum: ['ai', 'reused', 'template'] }),
  /** The AI's own line for this ball failed the fact check. */
  aiBlocked: boolean('ai_blocked').notNull().default(false),
  createdAt: when('created_at').notNull(),
}, (t) => [primaryKey({ columns: [t.matchId, t.seq] }), index('balls_cycle_idx').on(t.matchId, t.cycle)]);

export const predictions = pgTable('predictions', {
  id: uuid('id').primaryKey().defaultRandom(),
  matchId: text('match_id').notNull().references(() => matches.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  cycle: integer('cycle').notNull(),
  innings: integer('innings').notNull(),
  over: integer('over').notNull(),
  bucket: text('bucket', { enum: ['0-5', '6-10', '11+'] }).notNull(),
  /** The receipt: the last ball bowled when this was saved, and the ball that locked it. */
  savedAtSeq: integer('saved_at_seq').notNull(),
  lockedAtSeq: integer('locked_at_seq'),
  status: text('status', { enum: ['open', 'settled', 'void'] }).notNull().default('open'),
  overRuns: integer('over_runs'),
  points: integer('points'),
  createdAt: when('created_at').notNull().defaultNow(),
}, (t) => [
  // The database itself refuses a second prediction, however many requests arrive at once.
  unique('one_prediction_per_over').on(t.userId, t.matchId, t.cycle, t.innings, t.over),
  index('predictions_over_idx').on(t.matchId, t.cycle, t.innings, t.over),
]);

export const chatMessages = pgTable('chat_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  matchId: text('match_id').notNull().references(() => matches.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  text: text('text').notNull(),
  hidden: boolean('hidden').notNull().default(false),
  createdAt: when('created_at').notNull().defaultNow(),
}, (t) => [index('chat_recent_idx').on(t.matchId, t.createdAt)]);

/** One report per fan per message, whatever the code does. */
export const chatReports = pgTable('chat_reports', {
  messageId: uuid('message_id').notNull().references(() => chatMessages.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  createdAt: when('created_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.messageId, t.userId] })]);

/** Free virtual seats. The two unique rules mean one fan per seat and one seat per fan, whatever the code does. */
export const seats = pgTable('seats', {
  matchId: text('match_id').notNull().references(() => matches.id),
  seat: text('seat').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  takenAt: when('taken_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.matchId, t.seat] }), unique('one_seat_per_fan').on(t.matchId, t.userId)]);

/** Fans' player of the match: one row per fan per match, so a second vote replaces the first. */
export const playerVotes = pgTable('player_votes', {
  matchId: text('match_id').notNull().references(() => matches.id),
  cycle: integer('cycle').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  player: text('player').notNull(),
  createdAt: when('created_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.matchId, t.cycle, t.userId] })]);

/** Crashes reported by browsers. The same crash is one row with a count. */
export const crashes = pgTable('crashes', {
  message: text('message').primaryKey(),
  times: integer('times').notNull().default(1),
  lastAt: when('last_at').notNull().defaultNow(),
});

export const inningsSummaries = pgTable('innings_summaries', {
  matchId: text('match_id').notNull().references(() => matches.id),
  cycle: integer('cycle').notNull(),
  innings: integer('innings').notNull(),
  team: text('team').notNull(),
  headline: text('headline').notNull(),
  highlights: jsonb('highlights').$type<Highlight[]>().notNull(),
  source: text('source', { enum: ['ai', 'template'] }).notNull(),
  createdAt: when('created_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.matchId, t.cycle, t.innings] })]);

export const matchResults = pgTable('match_results', {
  matchId: text('match_id').notNull().references(() => matches.id),
  cycle: integer('cycle').notNull(),
  text: text('text').notNull(),
  first: text('first_team').notNull(),
  second: text('second_team').notNull(),
  firstScore: text('first_score').notNull(),
  secondScore: text('second_score').notNull(),
  createdAt: when('created_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.matchId, t.cycle] })]);

export const pushSubscriptions = pgTable('push_subscriptions', {
  endpoint: text('endpoint').primaryKey(),
  matchId: text('match_id').notNull().references(() => matches.id),
  /** Alerts are for one match, so they stop by themselves when it ends. */
  cycle: integer('cycle').notNull(),
  keys: jsonb('keys').$type<{ p256dh: string; auth: string }>().notNull(),
  createdAt: when('created_at').notNull().defaultNow(),
});

/** Generated secrets and small counters. */
export const settings = pgTable('settings', { key: text('key').primaryKey(), value: text('value').notNull() });
