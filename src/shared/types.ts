// The words the whole app uses. Server, engine, browser and tests all import these.

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run out' | 'stumped';

/** One delivery. These facts are the only source of truth for every score and statistic. */
export interface BallFacts {
  innings: 1 | 2;
  /** The first over is 1, the same number fans use when they predict. */
  over: number;
  /** 1 to 6. A wide or no-ball keeps the number, because it must be bowled again. */
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  /** Runs off the bat only. */
  runs: number;
  /** Runs not off the bat. Team total for the ball is runs + extras. */
  extras: number;
  extraType: ExtraType | null;
  isWicket: boolean;
  wicketType: WicketType | null;
  freeHit: boolean;
  zone: string | null;
  angle: number | null;
  distance: number | null;
}

export interface Score {
  runs: number;
  wickets: number;
  /** Cricket notation, for example "4.2". */
  overs: string;
  runRate: number;
}

/** 'reused' is an earlier AI line, given this ball's names, place and score. */
export type CommentarySource = 'ai' | 'reused' | 'template';

export interface Ball extends BallFacts {
  type: 'ball';
  matchId: string;
  seq: number;
  /** Which run of the always-live match this ball belongs to. */
  cycle: number;
  totalRuns: number;
  score: Score;
  /** Server time in milliseconds when the ball was stored. */
  ts: number;
  commentary: string | null;
  commentarySource: CommentarySource | null;
}

export interface BatterCard { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null }
export interface BowlerCard { name: string; legal: number; runs: number; wickets: number; wides: number; noballs: number; maidens: number }

export interface InningsState {
  team: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legal: number;
  extras: { wide: number; noball: number; bye: number; legbye: number };
  batters: BatterCard[];
  striker: number;
  nonStriker: number;
  bowlers: BowlerCard[];
  /** Runs and wickets of each over that has started. */
  overs: { runs: number; wickets: number; charged: number }[];
  partnership: { runs: number; balls: number };
  fall: { wicket: number; runs: number; overs: string; batter: string }[];
  closed: boolean;
}

export interface MatchState {
  cycle: number;
  fixture: number;
  seq: number;
  /** Last seq before this cycle began. */
  startSeq: number;
  maxOvers: number;
  innings: 1 | 2;
  inns: InningsState[];
  target: number | null;
  freeHit: boolean;
  result: { winner: string | null; text: string } | null;
}

export interface LeaderRow { rank: number; userId: string; name: string; points: number; streak: number; accuracy: number; played: number; shirt: string | null }
/** Fans who sit together score together: points won in one match by everyone in a stand. */
export interface StandRow { stand: string; points: number; fans: number }
export interface ChatMessage { id: string; matchId: string; userId: string; name: string; text: string; ts: number; shirt?: string | null }
export interface Highlight { text: string; seqs: number[] }
export interface InningsSummary { matchId: string; cycle: number; innings: number; team: string; headline: string; highlights: Highlight[]; source: 'ai' | 'template'; ts: number }

/** Everything the server can send over the WebSocket. Only real deliveries use type "ball". */
export type ServerEvent =
  | Ball
  | { type: 'commentary_update'; matchId: string; ballSeq: number; commentary: string; source: CommentarySource }
  | ({ type: 'chat' } & ChatMessage)
  | { type: 'chat_hidden'; matchId: string; id: string }
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderRow[]; stands: StandRow[]; settled: { cycle: number; innings: number; over: number; runs: number; bucket: Bucket } | null }
  | { type: 'player_votes'; matchId: string; cycle: number; votes: Record<string, number> }
  | { type: 'seat'; matchId: string; seat: string; userId: string; name: string }
  /** Stands where two or more fans had the last over exactly right. */
  | { type: 'roar'; matchId: string; over: number; stands: { stand: string; fans: number }[] }
  /** The fact check stopped the AI's line for this ball. Its own message, so the ball format never changes. */
  | { type: 'line_blocked'; matchId: string; ballSeq: number }
  | ({ type: 'innings_summary' } & InningsSummary)
  | { type: 'votes'; matchId: string; cycle: number; innings: number; over: number; votes: Record<Bucket, number> };
