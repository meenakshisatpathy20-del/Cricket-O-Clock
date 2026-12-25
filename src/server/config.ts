const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const e = process.env;
if (!e.DATABASE_URL) throw new Error('DATABASE_URL is not set. Copy .env.example to .env, or run "docker compose up".');

export const config = {
  production: e.NODE_ENV === 'production',
  port: num(e.PORT, 3000),
  databaseUrl: e.DATABASE_URL,
  redisUrl: e.REDIS_URL || null,
  jwtSecret: e.JWT_SECRET || null,
  admin: e.ADMIN_EMAIL && e.ADMIN_PASSWORD ? { email: e.ADMIN_EMAIL.toLowerCase(), password: e.ADMIN_PASSWORD } : null,
  ballIntervalMs: num(e.BALL_INTERVAL_MS, 2500),
  maxOvers: num(e.MATCH_OVERS, 10),
  /** Newest balls kept in memory and sent to a returning fan: more than an hour of play. */
  /** Balls kept in memory for fast catch-ups. Older ones are read from the database. */
  replayLimit: num(e.REPLAY_LIMIT, 1500),
  /** The two shared logins in the README, for judges. Off unless asked for. */
  testLogins: e.TEST_LOGINS === 'on',
  /** Background fans in the always-live match, each marked "(bot)". 0 turns them off. */
  bots: Math.min(20, Math.max(0, num(e.BOTS, 20))),
  /** How long finished matches stay in the database. */
  keepDays: num(e.KEEP_DAYS, 14),
  ai: {
    provider: e.AI_PROVIDER || 'gemini', key: e.AI_API_KEY || null, model: e.AI_MODEL || null, baseUrl: e.AI_BASE_URL || null,
    minGapMs: num(e.AI_MIN_GAP_MS, 0), patience: num(e.AI_PATIENCE, 1), dailyLimit: num(e.AI_DAILY_LIMIT, 5000),
  },
  /** Behind a proxy, the header it sets to the visitor's real address. Never trust one that visitors can write themselves. */
  ipHeader: e.IP_HEADER?.toLowerCase() || null,
  simBallsPerMinute: num(e.SIM_BALLS_PER_MINUTE, 1200),
  webOff: e.WEB === 'off',
} as const;
