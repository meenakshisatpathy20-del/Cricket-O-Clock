// Every HTTP address in the contract, plus a few for our own pages.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ballsToLock, nextOver, openOver } from '../engine/predictions.ts';
import { matchPulse, winChance } from '../engine/insight.ts';
import { badgesFor, levelFor } from '../engine/badges.ts';
import { currentInnings, runRate, scoreOf } from '../engine/rules.ts';
import { OUTCOMES } from '../engine/simulator.ts';
import { BUCKETS } from '../shared/types.ts';
import { parseSeat } from '../shared/seats.ts';
import { parseShirt } from '../shared/shirt.ts';
import { TEAMS } from '../shared/teams.ts';
import { type Answer, askMatch } from './ai/ask.ts';
import { count, counters } from './ai/counters.ts';
import { buildFacts } from './ai/facts.ts';
import { ABUSE, FINE } from './ai/moderation-examples.ts';
import { isAbusive, locallyAbusive } from './ai/moderation.ts';
import { aiStatus } from './ai/provider.ts';
import { keepGuest, logIn, requireAdmin, requireUser, signUp, userFrom, wearShirt } from './auth.ts';
import { publish, redisReady } from './bus.ts';
import { config } from './config.ts';
import { room, viewers } from './hub.ts';
import { isTestLogin, TEST_ADMIN_BALLS } from './testlogins.ts';
import { source } from './source.ts';
import { failedLogins, waitTime, waitToSpend } from './limits.ts';
import { simulate } from './play.ts';
import { isPushAddress, pushKey, removePush, savePush } from './push.ts';
import { ballsAfter, blockedLines, cycleBalls, fanStats, getMatch, lastFansPlayer, leaderboard, matchAt, MATCHES, momentOf, myPlayerVote, myPredictions, playerVotes, recentChat, recentCrashes, recentResults, reportChat, saveChat, saveCrash, savePrediction, seatsTaken, sentBefore, standBoard, summaries, takeSeat, verify, votePlayer, votesFor } from './store.ts';

/** Takes out hidden control characters: one that the database refuses, and ones that flip the text around them. */
const typed = z.string().transform((s) => s.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' '));
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(200));
const signupBody = z.object({ email, password: z.string().min(6, 'Password needs at least 6 characters').max(200), name: typed.pipe(z.string().trim().min(1, 'Enter your name').max(40).refine((n) => !locallyAbusive(n), 'Please choose a friendlier name')) });
const keepBody = signupBody.omit({ name: true });
const loginBody = z.object({ email, password: z.string().min(1).max(200) });
const predictionBody = z.object({ innings: z.union([z.literal(1), z.literal(2)]), over: z.number().int().min(1), bucket: z.enum(BUCKETS), cycle: z.number().int().min(0).optional() });
const chatBody = z.object({ text: typed.pipe(z.string().trim().min(1, 'Write a message first').max(280, 'Keep it under 280 characters')), id: z.uuid().optional() });
const askBody = z.object({ question: typed.pipe(z.string().trim().min(2, 'Ask a question first').max(300, 'Keep it under 300 characters')), seq: z.number().int().min(1).optional() });
const seatBody = z.object({ seat: z.string().refine((s) => parseSeat(s) !== null, 'No such seat') });
const shirtBody = z.object({ shirt: z.string().refine((s) => parseShirt(s) !== null, 'Pick a team and a number from 0 to 99') });
const playerBody = z.object({ player: z.string().min(1).max(60), cycle: z.number().int().min(0) });
const reportBody = z.object({ kind: z.enum(['crash', 'caught_up', 'rebuilt']), message: typed.pipe(z.string().max(300)).optional(), ms: z.number().min(0).max(600_000).optional() });
const simulateBody = z.object({ outcome: z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.enum([...OUTCOMES, 'end-innings']).optional()), count: z.number().int().min(1).max(130).default(1) });
const pushBody = z.object({ endpoint: z.string().max(1000).refine(isPushAddress, 'Unknown push service'), keys: z.object({ p256dh: z.string().regex(/^[\w+/=-]{1,200}$/), auth: z.string().regex(/^[\w+/=-]{1,100}$/) }) });
/** The largest number a database column of ours can hold. Anything above it is a mistake, not a server fault. */
const MAX = 2_000_000_000;
const sinceQuery = z.object({ since: z.coerce.number().int().min(0).max(MAX).default(0) });

const matchId = (req: FastifyRequest) => (req.params as { id: string }).id;

export function addApi(app: FastifyInstance) {
  // An empty JSON body counts as {}, so a visitor without rights gets 401 or 403 instead of a complaint about the body.
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => (body === '' ? done(null, {}) : parseJson(req, body as string, done)));

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: err.issues[0].message, field: err.issues[0].path.join('.') || undefined });
    const code = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    if (code === 500) console.error(err);
    return reply.code(code).send({ error: code === 500 ? 'Something went wrong on our side. Please try again.' : err.message });
  });
  const matchExists = async (req: FastifyRequest, reply: FastifyReply) => { if (!room(matchId(req))) return reply.code(404).send({ error: 'Match not found' }); };
  const open = { preHandler: matchExists };
  const fan = { preHandler: [matchExists, requireUser] };
  const tooMany = (reply: FastifyReply, wait: number, error: string) => reply.code(429).header('retry-after', Math.ceil(wait / 1000)).send({ error, retryAfterMs: wait });

  /** The visitor's address. Behind a proxy it comes from the one header the proxy sets, never from a list visitors can add to. */
  const addressOf = (req: FastifyRequest) => { const h = config.ipHeader && req.headers[config.ipHeader]; return typeof h === 'string' && h ? h : req.ip; };
  /** For addresses that need no login: at most `limit` requests a minute from one place. */
  const gentle = (name: string, limit: number) => async (req: FastifyRequest, reply: FastifyReply) => {
    const wait = await waitTime(`${name}:${addressOf(req)}`, limit, 60_000);
    if (wait > 0) return tooMany(reply, wait, 'Too many requests. Try again in a moment.');
  };

  app.get('/api/health', async () => ({ status: 'ok' }));

  // Checking a password is slow on purpose, so one address can't ask for thousands. Far above what a full office needs.
  const busy = gentle('auth', 300);
  app.post('/api/auth/signup', { preHandler: busy }, async (req, reply) => {
    const b = signupBody.parse(req.body);
    if (isTestLogin(b.email)) return reply.code(409).send({ error: 'That address is kept for the test logins.' });
    const session = await signUp(b.email, b.password, b.name);
    return session ? reply.code(201).send(session) : reply.code(409).send({ error: 'That email already has an account. Log in instead.' });
  });
  app.post('/api/auth/login', { preHandler: busy }, async (req, reply) => {
    // Counted for this email from this address, so a stranger's wrong guesses can't lock the real owner out.
    const b = loginBody.parse(req.body), who = `${b.email} ${addressOf(req)}`;
    // Anyone may know the shared logins, so wrong guesses must not lock judges out of them.
    const wait = isTestLogin(b.email) ? 0 : failedLogins(who);
    if (wait > 0) return tooMany(reply, wait, 'Too many wrong passwords. Try again in a few minutes.');
    const session = await logIn(b.email, b.password);
    if (!session) { if (!isTestLogin(b.email)) failedLogins(who, true); return reply.code(401).send({ error: 'Wrong email or password' }); }
    return session;
  });
  // A guest adds an email and password, and keeps their points, seat and badges.
  app.post('/api/auth/keep', { preHandler: [gentle('keep', 10), requireUser] }, async (req, reply) => {
    const b = keepBody.parse(req.body);
    return await keepGuest(req.user, b.email, b.password) ?? reply.code(409).send({ error: 'That email already has an account, or this account already has an email.' });
  });
  app.get('/api/auth/me', { preHandler: requireUser }, async (req) => ({ user: req.user }));

  app.post('/api/auth/me', { preHandler: requireUser }, async (req) => ({ user: await wearShirt(req.user.id, shirtBody.parse(req.body).shirt) }));

  const summary = (id: string) => {
    const r = room(id)!;
    const s = r.state, inn = currentInnings(s), last = r.recent.at(-1);
    const team = (code: string) => ({ code, name: TEAMS[code].name, flag: TEAMS[code].flag });
    const left = s.maxOvers * 6 - inn.legal;
    return {
      id, title: MATCHES.find((m) => m.id === id)!.title, status: id === 'demo' ? 'live' : s.result ? 'finished' : 'live', simulated: source.simulated, format: `T${s.maxOvers}`,
      teams: [team(s.inns[0].team), team(s.inns[0].bowlingTeam)], batting: inn.team, innings: s.innings, score: scoreOf(inn), target: s.target,
      firstInnings: s.inns[1] ? scoreOf(s.inns[0]) : null, requiredRate: s.target && !s.result && left > 0 ? runRate(s.target - inn.runs, left) : null,
      winChance: winChance(s), pulse: matchPulse(s, last?.runs, last?.isWicket), result: s.result, nextOver: nextOver(s), ballsToLock: ballsToLock(s), lastSeq: r.last, streamId: r.streamId, viewers: viewers(id),
    };
  };
  app.get('/api/matches', async () => ({ matches: MATCHES.map((m) => summary(m.id)) }));
  app.get('/api/matches/:id', open, async (req) => {
    const id = matchId(req), s = room(id)!.state;
    const [sums, results] = await Promise.all([summaries(id), recentResults(id)]);
    return { match: summary(id), state: s, summaries: sums, results };
  });

  // Every ball after `since`, oldest first. A very old `since` gets the newest 1,500 (over an hour of play).
  app.get('/api/matches/:id/balls', open, async (req) => ({ balls: await ballsAfter(matchId(req), sinceQuery.parse(req.query).since) }));

  const oneBall = z.object({ seq: z.coerce.number().int().min(1).max(MAX) });
  app.get('/api/matches/:id/balls/:seq', { preHandler: [matchExists, gentle('moment', 60)] }, async (req, reply) => {
    const balls = await momentOf(matchId(req), oneBall.parse(req.params).seq);
    return balls ? { balls, maxOvers: room(matchId(req))!.state.maxOvers } : reply.code(404).send({ error: 'That ball is too old to replay' });
  });

  app.post('/api/matches/:id/predictions', fan, async (req, reply) => {
    const b = predictionBody.parse(req.body);
    const r = await savePrediction(matchId(req), req.user.id, b.innings, b.over, b.bucket, b.cycle);
    if (r.saved) return reply.code(201).send({ prediction: r.saved });
    return reply.code(409).send(r.error === 'duplicate' ? { error: 'You already predicted this over', code: 'duplicate' } : { error: 'That over has started or is not in this match, so it is locked', code: 'locked' });
  });
  app.get('/api/matches/:id/predictions', fan, async (req) => ({ predictions: await myPredictions(matchId(req), req.user.id) }));
  app.get('/api/matches/:id/votes', open, async (req, reply) => {
    const q = z.object({ innings: z.coerce.number().pipe(z.union([z.literal(1), z.literal(2)])), over: z.coerce.number().int().min(1).max(MAX) }).parse(req.query);
    const s = room(matchId(req))!.state;
    // Votes stay hidden until the over starts, so nobody can copy the crowd.
    if (openOver(s, q.innings, q.over)) return reply.code(409).send({ error: 'Votes appear when the over starts' });
    return { votes: await votesFor(matchId(req), { cycle: s.cycle, ...q }) };
  });
  app.get('/api/matches/:id/leaderboard', open, async (req) => ({ leaderboard: await leaderboard(matchId(req)), stands: await standBoard(matchId(req), room(matchId(req))!.state.cycle) }));

  app.get('/api/matches/:id/chat', open, async (req) => ({ messages: await recentChat(matchId(req)) }));
  app.post('/api/matches/:id/chat', fan, async (req, reply) => {
    const { text, id } = chatBody.parse(req.body);
    const already = async () => { const m = id && await sentBefore(id, req.user.id); return m ? reply.code(200).send({ message: { id, userId: req.user.id, name: req.user.name, shirt: req.user.shirt, ...m } }) : null; };
    if (await already()) return reply;
    const wait = await waitTime(`chat:${matchId(req)}:${req.user.id}`, 5, 10_000);
    if (wait > 0) return tooMany(reply, wait, 'You can send 5 messages every 10 seconds');
    if (await isAbusive(text)) return reply.code(422).send({ error: 'Message blocked by moderation' });
    const message = await saveChat(matchId(req), req.user, text, id);
    if (!message) return await already() ?? reply.code(409).send({ error: 'That message id is taken' });
    await publish('event', { type: 'chat', ...message });
    return reply.code(201).send({ message });
  });

  // No filter is perfect, so fans can take down what slips through.
  app.post('/api/matches/:id/chat/:message/report', fan, async (req, reply) => {
    const id = matchId(req), message = z.uuid().parse((req.params as { message: string }).message);
    const wait = await waitTime(`chat-report:${req.user.id}`, 10, 60_000);
    if (wait > 0) return tooMany(reply, wait, 'That is a lot of reports. Try again in a minute.');
    const done = await reportChat(id, message, isTestLogin(req.user.email) ? { id: req.user.id, role: 'fan' } : req.user);
    if (done === 'unknown') return reply.code(404).send({ error: 'No such message' });
    if (done === 'own') return reply.code(409).send({ error: 'You can’t report your own message' });
    if (done === 'hidden') { count('chat_hidden'); await publish('event', { type: 'chat_hidden', matchId: id, id: message }); }
    return reply.code(202).send({ hidden: done === 'hidden' });
  });

  // The fans' player of the match.
  const votesNow = async (id: string, cycle: number, userId?: string) => {
    const [votes, mine, last] = await Promise.all([playerVotes(id, cycle), userId ? myPlayerVote(id, cycle, userId) : null, lastFansPlayer(id, cycle)]);
    return { cycle, votes, mine, last };
  };
  app.get('/api/matches/:id/player-votes', open, async (req) => votesNow(matchId(req), room(matchId(req))!.state.cycle, (await userFrom(req))?.id));
  app.post('/api/matches/:id/player-votes', fan, async (req, reply) => {
    const { player, cycle } = playerBody.parse(req.body), id = matchId(req);
    const wait = await waitTime(`player:${req.user.id}`, 10, 60_000);
    if (wait > 0) return tooMany(reply, wait, 'You are changing your vote a lot. Try again in a minute.');
    const done = await votePlayer(id, req.user.id, player, cycle);
    if (done === 'closed') return reply.code(409).send({ error: 'Voting for that match has closed', code: 'closed' });
    if (done === 'unknown') return reply.code(400).send({ error: 'That player is not in this match' });
    const now = await votesNow(id, cycle, req.user.id);
    await publish('event', { type: 'player_votes', matchId: id, cycle, votes: now.votes });
    return reply.code(201).send(now);
  });
  app.get('/api/matches/:id/me', fan, async (req) => {
    const stats = await fanStats(matchId(req), req.user.id);
    return { stats, level: levelFor(stats.points), badges: badgesFor(stats) };
  });

  // Free virtual seats: no payment, no real ticket.
  app.get('/api/matches/:id/seats', open, async (req) => ({ seats: await seatsTaken(matchId(req)) }));
  app.post('/api/matches/:id/seats', fan, async (req, reply) => {
    const { seat } = seatBody.parse(req.body), id = matchId(req);
    const wait = await waitTime(`seat:${req.user.id}`, 10, 60_000);
    if (wait > 0) return tooMany(reply, wait, 'You are moving seats a lot. Try again in a minute.');
    if (!await takeSeat(id, req.user.id, seat)) return reply.code(409).send({ error: 'Someone just took that seat. Pick another.' });
    await publish('event', { type: 'seat', matchId: id, seat, userId: req.user.id, name: req.user.name });
    return reply.code(201).send({ seat });
  });

  app.post('/api/matches/:id/ask', open, async (req, reply) => {
    const { question, seq } = askBody.parse(req.body);
    const id = matchId(req);
    const user = await userFrom(req);
    const wait = await waitTime(`ask:${user?.id ?? addressOf(req)}`, user ? 20 : 60, 60_000);
    if (wait > 0) return tooMany(reply, wait, 'That is a lot of questions. Try again in a moment.');
    // After 10 quick questions, the scorebook answers when it can, so one fan can't use up everyone's AI.
    const preferAi = await waitTime(`ask-ai:${user?.id ?? addressOf(req)}`, 10, 60_000) === 0;
    // Whether the fact check stopped the AI goes in a header, so the reply itself always has the same four fields.
    const reveal = ({ blocked, ...answer }: Answer) => { reply.header('x-fact-check', blocked ? 'blocked' : 'passed'); return answer; };
    const match = (await getMatch(id))!;
    if (seq && seq < match.state.seq) {
      // A fan matching a delayed TV is asking about the match up to the ball they have seen, so later balls stay secret.
      const then = seq > match.state.seq - 200 ? await matchAt(id, seq, match.state.maxOvers) : null;
      if (!then) return reply.code(400).send({ error: 'That ball is too long ago' });
      const known = (await recentResults(id)).filter((r) => r.cycle < then.state.cycle);
      return askMatch(question, then.state, buildFacts(then.state, then.balls, known), preferAi).then(reveal);
    }
    const [balls, results] = await Promise.all([cycleBalls(id, match.state.cycle), recentResults(id)]);
    // A ball may have been stored between the two reads, so use only the balls this score knows about.
    return askMatch(question, match.state, buildFacts(match.state, balls.filter((b) => b.seq <= match.state.seq), results), preferAi).then(reveal);
  });
  app.get('/api/matches/:id/fact-checks', open, async (req) => ({ blocked: await blockedLines(matchId(req)) }));

  app.post('/api/matches/:id/simulate', { preHandler: [matchExists, requireAdmin] }, async (req, reply) => {
    const b = simulateBody.parse(req.body ?? {});
    const most = isTestLogin(req.user.email) ? TEST_ADMIN_BALLS : config.simBallsPerMinute;
    // "end-innings" is one request but many balls, so it costs every legal ball that is left.
    const s = room(matchId(req))!.state, inn = currentInnings(s), cost = b.outcome === 'end-innings' ? (s.result || inn.closed ? s.maxOvers * 6 : s.maxOvers * 6 - inn.legal) : b.count;
    const wait = waitToSpend(`sim:${req.user.id}`, cost, most, 60_000);
    if (wait > 0) return tooMany(reply, wait, `At most ${most} simulated balls a minute`);
    return { balls: await simulate(matchId(req), b.outcome, b.count) };
  });

  app.get('/api/matches/:id/verify', { preHandler: [matchExists, gentle('verify', 60)] }, async (req) => verify(matchId(req)));
  const filter = { abuse: ABUSE.length, abuseBlocked: ABUSE.filter(locallyAbusive).length, fine: FINE.length, fineBlocked: FINE.filter(locallyAbusive).length };
  app.get('/api/proof', { preHandler: gentle('proof', 120) }, async () => ({ filter, counters: await counters(), ai: aiStatus(), redis: redisReady(), viewers: viewers('demo'), uptimeSeconds: Math.round(process.uptime()), lastSeq: room('demo')!.last }));

  // Crashes and catch-ups reported by browsers. Totals are public on the Proof page; only an admin sees the error text.
  app.post('/api/report', { preHandler: gentle('report', 30) }, async (req, reply) => {
    const { kind, message, ms = 0 } = reportBody.parse(req.body);
    if (kind === 'crash') { count('crash'); await saveCrash(message || 'Unknown'); }
    else count(kind === 'rebuilt' ? 'sync_rebuilt' : ms > 3000 ? 'sync_slow' : 'sync_ok');
    return reply.code(202).send({ ok: true });
  });
  app.get('/api/crashes', { preHandler: requireAdmin }, async (req, reply) => isTestLogin(req.user.email) ? reply.code(403).send({ error: 'The shared test admin can’t read crash reports' }) : ({ crashes: await recentCrashes() }));

  app.get('/api/push/key', async () => ({ key: pushKey() }));
  app.post('/api/matches/:id/push', { preHandler: [matchExists, gentle('push', 30)] }, async (req, reply) => { await savePush(matchId(req), pushBody.parse(req.body)); return reply.code(201).send({ ok: true }); });
  app.post('/api/push/remove', { preHandler: gentle('push', 30) }, async (req) => { await removePush(z.object({ endpoint: z.string().max(1000) }).parse(req.body).endpoint); return { ok: true }; });
}
