// Everything that changes a match goes through here, one database transaction at a time.
import { hideSecrets } from './redact.ts';
import { and, asc, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import { applyBall, bucketOf, currentInnings, isLegal, newMatch, prepare, replay, runRate, scoreOf, toOvers } from '../engine/rules.ts';
import type { Outcome } from '../engine/simulator.ts';
import { source } from './source.ts';
import { openOver } from '../engine/predictions.ts';
import type { FanStats } from '../engine/badges.ts';
import { mostVoted } from '../engine/impact.ts';
import { TEAMS } from '../shared/teams.ts';
import type { Ball, Bucket, ChatMessage, CommentarySource, InningsState, LeaderRow, MatchState, StandRow } from '../shared/types.ts';
import { BUCKETS } from '../shared/types.ts';
import { config } from './config.ts';
import { templateLine } from './ai/templates.ts';
import { db, schema as t } from './db/index.ts';

export const MATCHES = [{ id: 'demo', title: 'Always-live match' }, { id: 'practice', title: 'Practice ground' }];

export async function ensureMatches() {
  await db.insert(t.matches).values(MATCHES.map((m) => ({ ...m, state: newMatch(0, 0, config.maxOvers) }))).onConflictDoNothing();
}

type BallRow = typeof t.balls.$inferSelect;
export function toBall(r: BallRow): Ball {
  return {
    type: 'ball', matchId: r.matchId, seq: r.seq, cycle: r.cycle, innings: r.innings, over: r.over, ballInOver: r.ballInOver,
    batter: r.batter, nonStriker: r.nonStriker, bowler: r.bowler, runs: r.runs, extras: r.extras, extraType: r.extraType, totalRuns: r.runs + r.extras,
    isWicket: r.isWicket, wicketType: r.wicketType, freeHit: r.freeHit, zone: r.zone, angle: r.angle, distance: r.distance,
    score: { runs: r.scoreRuns, wickets: r.scoreWickets, overs: toOvers(r.scoreLegal), runRate: runRate(r.scoreRuns, r.scoreLegal) },
    ts: r.createdAt.getTime(), commentary: r.commentary, commentarySource: r.commentarySource,
  };
}

export const getMatch = async (id: string) => (await db.select().from(t.matches).where(eq(t.matches.id, id)))[0] ?? null;

/** Newest balls after `since`, oldest first. */
/** Oldest first. From 0 it is the newest page, for someone just arriving. From any other number it is the page that follows, so asking again and again misses nothing. */
export async function ballsAfter(matchId: string, since: number, limit = config.replayLimit): Promise<Ball[]> {
  const rows = await db.select().from(t.balls).where(and(eq(t.balls.matchId, matchId), gt(t.balls.seq, since))).orderBy(since ? asc(t.balls.seq) : desc(t.balls.seq)).limit(limit);
  return (since ? rows : rows.reverse()).map(toBall);
}
export const cycleBalls = async (matchId: string, cycle: number): Promise<Ball[]> =>
  (await db.select().from(t.balls).where(and(eq(t.balls.matchId, matchId), eq(t.balls.cycle, cycle))).orderBy(asc(t.balls.seq))).map(toBall);

export interface Settled { cycle: number; innings: 1 | 2; over: number; runs: number; bucket: Bucket }
export interface Bowled { ball: Ball; state: MatchState; settled: Settled | null; inningsEnded: InningsState | null; overStarted: boolean }

/**
 * Bowls one ball. The match row is locked first, so balls get their numbers one at a time
 * even if two servers or an admin try at the same moment. Returns null if it is too soon.
 */
export async function bowl(matchId: string, opts: { forced?: Outcome; minGapMs?: number } = {}): Promise<Bowled | null> {
  return db.transaction(async (tx) => {
    const [match] = await tx.select().from(t.matches).where(eq(t.matches.id, matchId)).for('update');
    // One clock for every server: the database's.
    const now = (await tx.execute<{ now: string }>(sql`select clock_timestamp()::text as now`)).rows.map((r) => new Date(r.now))[0];
    if (opts.minGapMs && match.lastBallAt && now.getTime() - match.lastBallAt.getTime() < opts.minGapMs) return null;

    const facts = await source.next(match.state, opts.forced);
    if (!facts) return null;
    const state = applyBall(match.state, facts);
    const inn = currentInnings(state);
    const [row] = await tx.insert(t.balls).values({
      ...facts, matchId, seq: state.seq, cycle: state.cycle, scoreRuns: inn.runs, scoreWickets: inn.wickets, scoreLegal: inn.legal, createdAt: now,
      commentary: templateLine(facts), commentarySource: 'template',
    }).returning();
    await tx.update(t.matches).set({ state, lastSeq: state.seq, lastBallAt: now }).where(eq(t.matches.id, matchId));

    const overStarted = facts.over > (currentInnings(prepare(match.state)).overs.length);
    const thisOver = and(eq(t.predictions.matchId, matchId), eq(t.predictions.cycle, state.cycle), eq(t.predictions.innings, state.innings), eq(t.predictions.over, facts.over));
    if (overStarted) await tx.update(t.predictions).set({ lockedAtSeq: state.seq }).where(thisOver);

    let settled: Settled | null = null;
    if (inn.closed || (isLegal(facts) && inn.legal % 6 === 0)) {
      const runs = inn.overs[facts.over - 1].runs;
      const right = BUCKETS.indexOf(bucketOf(runs));
      const place = sql`(case ${t.predictions.bucket} when '0-5' then 0 when '6-10' then 1 else 2 end)`;
      await tx.update(t.predictions).set({
        status: 'settled', overRuns: runs, points: sql`case abs(${place} - ${right}) when 0 then 10 when 1 then 3 else 0 end`,
      }).where(and(thisOver, eq(t.predictions.status, 'open')));
      settled = { cycle: state.cycle, innings: state.innings, over: facts.over, runs, bucket: BUCKETS[right] };
    }
    if (inn.closed) {
      // Overs that will never be bowled are cancelled, not counted as wrong.
      await tx.update(t.predictions).set({ status: 'void' }).where(and(eq(t.predictions.matchId, matchId), eq(t.predictions.cycle, state.cycle), eq(t.predictions.innings, state.innings), eq(t.predictions.status, 'open')));
    }
    if (state.result) {
      const line = (i: InningsState) => `${i.runs}/${i.wickets} (${toOvers(i.legal)})`;
      await tx.insert(t.matchResults).values({ matchId, cycle: state.cycle, text: state.result.text, first: state.inns[0].team, second: state.inns[1].team, firstScore: line(state.inns[0]), secondScore: line(state.inns[1]) }).onConflictDoNothing();
    }
    return { ball: toBall(row), state, settled, inningsEnded: inn.closed ? inn : null, overStarted };
  });
}

export async function savePrediction(matchId: string, userId: string, innings: 1 | 2, over: number, bucket: Bucket, cycle?: number) {
  return db.transaction(async (tx) => {
    // A shared lock on the same row bowl() locks: the check and the save happen with no ball in between.
    const [match] = await tx.select().from(t.matches).where(eq(t.matches.id, matchId)).for('share');
    const target = openOver(match.state, innings, over);
    // Written offline for a match that has since ended? "Over 3" must not land in the next one.
    if (!target || (cycle !== undefined && cycle !== target.cycle)) return { error: 'locked' as const };
    const [saved] = await tx.insert(t.predictions).values({ matchId, userId, bucket, ...target, savedAtSeq: match.lastSeq }).onConflictDoNothing().returning();
    return saved ? { saved } : { error: 'duplicate' as const };
  });
}

export const myPredictions = (matchId: string, userId: string) =>
  db.select().from(t.predictions).where(and(eq(t.predictions.matchId, matchId), eq(t.predictions.userId, userId))).orderBy(desc(t.predictions.createdAt)).limit(10);

export async function votesFor(matchId: string, o: { cycle: number; innings: number; over: number }): Promise<Record<Bucket, number>> {
  const rows = await db.select({ bucket: t.predictions.bucket, n: sql<number>`count(*)::int` }).from(t.predictions)
    .where(and(eq(t.predictions.matchId, matchId), eq(t.predictions.cycle, o.cycle), eq(t.predictions.innings, o.innings), eq(t.predictions.over, o.over))).groupBy(t.predictions.bucket);
  return { '0-5': 0, '6-10': 0, '11+': 0, ...Object.fromEntries(rows.map((r) => [r.bucket, r.n])) };
}

/** Points, accuracy (exact answers) and current streak of exact answers, best first. */
export async function leaderboard(matchId: string, limit = 50): Promise<LeaderRow[]> {
  const { rows } = await db.execute<{ user_id: string; name: string; shirt: string | null; points: number; played: number; exact: number; streak: number }>(sql`
    with p as (
      select user_id, points, row_number() over (partition by user_id order by cycle desc, innings desc, over desc) as nth
      from predictions where match_id = ${matchId} and status = 'settled'
    ), last_miss as (select user_id, min(nth) as nth from p where points < 10 group by user_id)
    select p.user_id, u.name, u.shirt, sum(p.points)::int as points, count(*)::int as played,
      count(*) filter (where p.points = 10)::int as exact,
      count(*) filter (where p.nth < coalesce(m.nth, 1e9))::int as streak
    from p join users u on u.id = p.user_id and u.role <> 'bot' left join last_miss m on m.user_id = p.user_id
    group by p.user_id, u.name, u.shirt order by points desc, exact desc, played asc, u.name limit ${limit}`);
  return rows.map((r, i) => ({ rank: i + 1, userId: r.user_id, name: r.name, points: r.points, streak: r.streak, accuracy: Math.round((r.exact / r.played) * 100), played: r.played, shirt: r.shirt }));
}

/** Points won in this match by the fans sitting in each stand, best first. Empty stands are left out. */
export async function standBoard(matchId: string, cycle: number): Promise<StandRow[]> {
  const { rows } = await db.execute<{ stand: string; points: number; fans: number }>(sql`
    select left(s.seat, 1) as stand, coalesce(sum(p.points), 0)::int as points, count(distinct s.user_id)::int as fans
    from seats s left join predictions p on p.user_id = s.user_id and p.match_id = s.match_id and p.cycle = ${cycle} and p.status = 'settled'
    where s.match_id = ${matchId} and s.taken_at > ${new Date(Date.now() - SEAT_HELD_MS).toISOString()}::timestamptz
    group by 1 order by points desc, fans desc, stand`);
  return rows.map(({ stand, points, fans }) => ({ stand, points, fans }));
}

/** A message this fan already sent with this id, so a retry after a lost connection is not posted twice. */
export async function sentBefore(id: string, userId: string): Promise<{ text: string; matchId: string; ts: number } | null> {
  const [m] = await db.select().from(t.chatMessages).where(and(eq(t.chatMessages.id, id), eq(t.chatMessages.userId, userId)));
  return m ? { text: m.text, matchId: m.matchId, ts: m.createdAt.getTime() } : null;
}
/** Returns null if a message with this id exists already. */
export async function saveChat(matchId: string, { id: userId, name, shirt }: { id: string; name: string; shirt: string | null }, text: string, id?: string): Promise<ChatMessage | null> {
  const [m] = await db.insert(t.chatMessages).values({ id, matchId, userId, text }).onConflictDoNothing().returning();
  return m ? { id: m.id, matchId, userId, name, shirt, text, ts: m.createdAt.getTime() } : null;
}
const REPORTS_TO_HIDE = 3;
/** Three different fans, or one admin, take a message down. The row stays, so an admin can still see what was said. */
export async function reportChat(matchId: string, messageId: string, by: { id: string; role: string }): Promise<'unknown' | 'own' | 'counted' | 'hidden'> {
  return db.transaction(async (tx) => {
    // The lock makes reports of one message wait for each other, so the third is always noticed.
    const [m] = await tx.select().from(t.chatMessages).where(and(eq(t.chatMessages.id, messageId), eq(t.chatMessages.matchId, matchId))).for('update');
    if (!m) return 'unknown';
    if (m.userId === by.id && by.role !== 'admin') return 'own';
    await tx.insert(t.chatReports).values({ messageId, userId: by.id }).onConflictDoNothing();
    const reports = await tx.$count(t.chatReports, eq(t.chatReports.messageId, messageId));
    if (by.role !== 'admin' && reports < REPORTS_TO_HIDE) return 'counted';
    await tx.update(t.chatMessages).set({ hidden: true }).where(eq(t.chatMessages.id, messageId));
    return 'hidden';
  });
}
/** The match as it was just after ball `seq`, rebuilt from the stored balls. Null if we don't have that ball. */
export async function matchAt(matchId: string, seq: number, maxOvers: number): Promise<{ state: MatchState; balls: Ball[] } | null> {
  const [ball] = await db.select().from(t.balls).where(and(eq(t.balls.matchId, matchId), eq(t.balls.seq, seq)));
  if (!ball) return null;
  const balls = (await cycleBalls(matchId, ball.cycle)).filter((b) => b.seq <= seq);
  return { state: replay(ball.cycle, balls[0].seq - 1, maxOvers, balls), balls };
}
export async function recentChat(matchId: string): Promise<ChatMessage[]> {
  const rows = await db.select({ m: t.chatMessages, name: t.users.name, shirt: t.users.shirt }).from(t.chatMessages).innerJoin(t.users, eq(t.users.id, t.chatMessages.userId))
    .where(and(eq(t.chatMessages.matchId, matchId), eq(t.chatMessages.hidden, false))).orderBy(desc(t.chatMessages.createdAt)).limit(50);
  return rows.reverse().map(({ m, name, shirt }) => ({ id: m.id, matchId, userId: m.userId, name, shirt, text: m.text, ts: m.createdAt.getTime() }));
}

/** Everything badges and levels are worked out from. */
export async function fanStats(matchId: string, userId: string): Promise<FanStats> {
  const { rows: [r] } = await db.execute<Record<'points' | 'played' | 'exact' | 'big' | 'chase' | 'best' | 'votes', number>>(sql`
    with p as (
      select points, bucket, innings, row_number() over (order by cycle, innings, over) as nth,
        row_number() over (partition by points = 10 order by cycle, innings, over) as nth_alike
      from predictions where match_id = ${matchId} and user_id = ${userId} and status = 'settled'
    ), runs as (select count(*) as n from p where points = 10 group by nth - nth_alike)
    select coalesce(sum(points), 0)::int as points, count(*)::int as played, count(*) filter (where points = 10)::int as exact,
      count(*) filter (where points = 10 and bucket = '11+')::int as big, count(*) filter (where points = 10 and innings = 2)::int as chase,
      (select coalesce(max(n), 0)::int from runs) as best,
      (select count(*)::int from player_votes where match_id = ${matchId} and user_id = ${userId}) as votes
    from p`);
  return { points: r.points, played: r.played, exact: r.exact, bestStreak: r.best, bigOvers: r.big, chase: r.chase, playerVotes: r.votes };
}

export async function playerVotes(matchId: string, cycle: number): Promise<Record<string, number>> {
  const rows = await db.select({ player: t.playerVotes.player, n: sql<number>`count(*)::int` }).from(t.playerVotes)
    .where(and(eq(t.playerVotes.matchId, matchId), eq(t.playerVotes.cycle, cycle))).groupBy(t.playerVotes.player);
  return Object.fromEntries(rows.map((r) => [r.player, r.n]));
}
export async function myPlayerVote(matchId: string, cycle: number, userId: string): Promise<string | null> {
  const [v] = await db.select().from(t.playerVotes).where(and(eq(t.playerVotes.matchId, matchId), eq(t.playerVotes.cycle, cycle), eq(t.playerVotes.userId, userId)));
  return v?.player ?? null;
}
/** The fans' choice in the latest earlier match that had any votes. */
export async function lastFansPlayer(matchId: string, before: number) {
  const [v] = await db.select().from(t.playerVotes).where(and(eq(t.playerVotes.matchId, matchId), lt(t.playerVotes.cycle, before))).orderBy(desc(t.playerVotes.cycle)).limit(1);
  return v ? mostVoted(await playerVotes(matchId, v.cycle)) : null;
}
/** Saves or changes a vote. The shared lock means the match can't finish between the check and the save. */
export async function votePlayer(matchId: string, userId: string, player: string, cycle: number): Promise<'saved' | 'closed' | 'unknown'> {
  return db.transaction(async (tx) => {
    const [{ state }] = await tx.select().from(t.matches).where(eq(t.matches.id, matchId)).for('share');
    if (state.cycle !== cycle || state.result) return 'closed';
    if (![state.inns[0].team, state.inns[0].bowlingTeam].some((c) => TEAMS[c].squad.includes(player))) return 'unknown';
    await tx.insert(t.playerVotes).values({ matchId, cycle, userId, player })
      .onConflictDoUpdate({ target: [t.playerVotes.matchId, t.playerVotes.cycle, t.playerVotes.userId], set: { player, createdAt: new Date() } });
    return 'saved';
  });
}

export async function saveCrash(raw: string) {
  const message = hideSecrets(raw);
  await db.insert(t.crashes).values({ message }).onConflictDoUpdate({ target: t.crashes.message, set: { times: sql`${t.crashes.times} + 1`, lastAt: new Date() } });
  // Only the newest 200 are kept, so false reports can't fill the database.
  await db.execute(sql`delete from ${t.crashes} where ${t.crashes.lastAt} < (select last_at from ${t.crashes} order by last_at desc offset 199 limit 1)`);
}
export const recentCrashes = () => db.select().from(t.crashes).orderBy(desc(t.crashes.lastAt)).limit(20);

const SEAT_HELD_MS = 24 * 3_600_000;
/** Takes a seat and gives up the fan's old one. Returns false, changing nothing, if someone else has it. A bot always gives way to a fan. */
export async function takeSeat(matchId: string, userId: string, seat: string, isBot = false): Promise<boolean> {
  return db.transaction(async (tx) => {
    // One booking at a time per ground. Without this, two fans swapping seats could each wait for the other forever.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`seats:${matchId}`}))`);
    const [holder] = await tx.select({ userId: t.seats.userId, takenAt: t.seats.takenAt, role: t.users.role }).from(t.seats).innerJoin(t.users, eq(t.users.id, t.seats.userId)).where(and(eq(t.seats.matchId, matchId), eq(t.seats.seat, seat)));
    if (holder && holder.userId !== userId && (isBot || holder.role !== 'bot') && Date.now() - holder.takenAt.getTime() < SEAT_HELD_MS) return false;
    await tx.delete(t.seats).where(and(eq(t.seats.matchId, matchId), or(eq(t.seats.seat, seat), eq(t.seats.userId, userId))));
    await tx.insert(t.seats).values({ matchId, seat, userId });
    return true;
  });
}
export const seatsTaken = (matchId: string) =>
  db.select({ seat: t.seats.seat, userId: t.seats.userId, name: t.users.name }).from(t.seats).innerJoin(t.users, eq(t.users.id, t.seats.userId))
    .where(and(eq(t.seats.matchId, matchId), gt(t.seats.takenAt, new Date(Date.now() - SEAT_HELD_MS))));

export const saveCommentary = (matchId: string, seq: number, commentary: string, source: CommentarySource, aiBlocked = false) =>
  db.update(t.balls).set({ commentary, commentarySource: source, aiBlocked }).where(and(eq(t.balls.matchId, matchId), eq(t.balls.seq, seq)));

/** One ball and everything bowled before it in that match, so a shared link can rebuild the exact moment. Null if we don't have it. */
export async function momentOf(matchId: string, seq: number): Promise<Ball[] | null> {
  const [ball] = await db.select({ cycle: t.balls.cycle }).from(t.balls).where(and(eq(t.balls.matchId, matchId), eq(t.balls.seq, seq)));
  return ball ? (await cycleBalls(matchId, ball.cycle)).filter((b) => b.seq <= seq) : null;
}

/** Stands where at least `least` fans had the last over exactly right. */
export async function roaringStands(matchId: string, o: { cycle: number; innings: number; over: number }, least: number): Promise<{ stand: string; fans: number }[]> {
  const { rows } = await db.execute<{ stand: string; fans: number }>(sql`
    select left(s.seat, 1) as stand, count(*)::int as fans
    from seats s join predictions p on p.user_id = s.user_id and p.match_id = s.match_id
    where s.match_id = ${matchId} and s.taken_at > ${new Date(Date.now() - SEAT_HELD_MS).toISOString()}::timestamptz
      and p.cycle = ${o.cycle} and p.innings = ${o.innings} and p.over = ${o.over} and p.points = 10
    group by 1 having count(*) >= ${least} order by fans desc, stand`);
  return rows.map(({ stand, fans }) => ({ stand, fans }));
}

/** Recent balls whose AI line was stopped by the fact check, newest first. */
export const blockedLines = async (matchId: string) =>
  (await db.select({ seq: t.balls.seq }).from(t.balls).where(and(eq(t.balls.matchId, matchId), eq(t.balls.aiBlocked, true))).orderBy(desc(t.balls.seq)).limit(200)).map((b) => b.seq);

export const recentResults = (matchId: string) => db.select().from(t.matchResults).where(eq(t.matchResults.matchId, matchId)).orderBy(desc(t.matchResults.cycle)).limit(5);
/** The latest two innings summaries, which may belong to the match that has just finished. */
export const summaries = (matchId: string) =>
  db.select().from(t.inningsSummaries).where(eq(t.inningsSummaries.matchId, matchId)).orderBy(desc(t.inningsSummaries.cycle), desc(t.inningsSummaries.innings)).limit(2);

/** Rebuilds the current match from its stored balls and compares it with the live score. */
export async function verify(matchId: string) {
  return db.transaction(async (tx) => {
    const [match] = await tx.select().from(t.matches).where(eq(t.matches.id, matchId));
    const rows = (await tx.select().from(t.balls).where(and(eq(t.balls.matchId, matchId), eq(t.balls.cycle, match.state.cycle))).orderBy(asc(t.balls.seq))).map(toBall);
    const rebuilt = replay(match.state.cycle, match.state.startSeq, match.state.maxOvers, rows);
    // Compare field by field in a fixed order, because Postgres may reorder the keys of stored JSON.
    const tidy = (v: any): any => (Array.isArray(v) ? v.map(tidy) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, tidy(v[k])])) : v);
    const gaps = rows.filter((b, i) => b.seq !== match.state.startSeq + i + 1).length;
    return {
      ok: gaps === 0 && JSON.stringify(tidy(rebuilt)) === JSON.stringify(tidy(match.state)), ballsReplayed: rows.length, gaps,
      live: scoreOf(currentInnings(match.state)), rebuilt: scoreOf(currentInnings(rebuilt)), innings: match.state.innings,
    };
  }, { isolationLevel: 'repeatable read' });
}

export async function tidyUp() {
  const old = new Date(Date.now() - config.keepDays * 86_400_000);
  // Never the match being played: the practice ground can stand still for weeks, and its score is rebuilt from its balls.
  await db.delete(t.balls).where(and(lt(t.balls.createdAt, old), sql`${t.balls.cycle} < (select (state->>'cycle')::int from matches where id = ${t.balls.matchId})`));
  await db.delete(t.chatMessages).where(lt(t.chatMessages.createdAt, old));
  await db.delete(t.crashes).where(lt(t.crashes.lastAt, old));
}

// ---------- background fans (bots.ts) ----------
export const addBots = (rows: (typeof t.users.$inferInsert)[]) => db.insert(t.users).values(rows).onConflictDoNothing();
export const botFans = (limit: number) => db.select({ id: t.users.id, name: t.users.name, shirt: t.users.shirt }).from(t.users).where(eq(t.users.role, 'bot')).orderBy(asc(t.users.email)).limit(limit);
export async function lastChatAt(matchId: string): Promise<number> {
  const [m] = await db.select({ at: t.chatMessages.createdAt }).from(t.chatMessages).where(eq(t.chatMessages.matchId, matchId)).orderBy(desc(t.chatMessages.createdAt)).limit(1);
  return m?.at.getTime() ?? 0;
}
/** Bots predict in every match for weeks. Their old picks are no use to anyone, so only the last two matches are kept. */
export const clearOldBotPicks = (matchId: string, cycle: number) =>
  db.delete(t.predictions).where(and(eq(t.predictions.matchId, matchId), lt(t.predictions.cycle, cycle - 1), sql`${t.predictions.userId} in (select id from users where role = 'bot')`));
