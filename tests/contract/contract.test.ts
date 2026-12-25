// The hackathon contract, tested from outside through HTTP and WebSocket, on two real servers that share Redis.
// The AI is a stand-in that takes two seconds and sometimes lies, so we can test that neither matters.
import { randomUUID } from 'node:crypto';
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import net from 'node:net';
import { SignJWT } from 'jose';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ball } from '../../src/shared/types.ts';
import { TEAMS } from '../../src/shared/teams.ts';
import { pointsFor } from '../../src/engine/predictions.ts';
import { call, Client, newFan, problems, sleep, until } from '../helpers.ts';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://cricket:cricket@localhost:5432/cricket_test';
const REDIS = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';
const A = 'http://localhost:3911', B = 'http://localhost:3912';
const servers: ChildProcess[] = [];
const logs: string[] = [];
let admin = '';

const fakeAi = createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c;
  // Our first model is always out of requests, so nothing below works unless the second one takes over.
  if (JSON.parse(raw).model === 'used-up') { res.statusCode = 429; res.setHeader('retry-after', '1'); return res.end('{}'); }
  const [system, user] = JSON.parse(raw).messages.map((m: any) => m.content as string);
  let out: unknown = {};
  if (system.includes('commentator')) {
    await sleep(2000);
    out = { lines: user.split('\n').map((l: string) => { const [, n, bowler, batter, result] = l.match(/^seq (\d+): Bowler (.+?) to batter (.+?)\. Result: (.*)/)!; const seq = Number(n); return { seq, text: result.startsWith('WICKET') ? `Out! ${batter} has to go.` : seq % 5 === 0 ? `${batter} brings up 99 in style.` : `${bowler} to ${batter}: ${result.split(/[.,]/)[0].toLowerCase()}.` }; }) };
  } else if (system.includes('moderate')) out = { block: user.includes('sneaky insult') };
  else if (system.includes('Rewrite')) { const s = JSON.parse(user); out = { headline: `What an innings! ${s.headline}`, highlights: s.highlights }; }
  else if (system.includes('answer questions')) {
    const q = user.split('QUESTION\n')[1];
    const fact = user.match(/\[top_scorer\] (.*)/)?.[1];
    if (/top scorer/i.test(q)) out = { answerable: true, factIds: ['top_scorer'], answer: q.includes('lie') ? 'He has 777 runs!' : `Easy one! ${fact}` };
    else out = { answerable: false };
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }));
});

function start(port: number) {
  const child = spawn('node', ['--import', 'tsx', 'src/server/index.ts'], {
    env: { ...process.env, NODE_ENV: 'production', IP_HEADER: 'x-test-ip', REPLAY_LIMIT: '200', WEB: 'off', PORT: String(port), DATABASE_URL: DB, REDIS_URL: REDIS, JWT_SECRET: 'test-secret-that-is-long-enough-for-hs256', TEST_LOGINS: 'on', ADMIN_EMAIL: 'boss@example.com', ADMIN_PASSWORD: 'boss-password', AI_PROVIDER: 'openai', AI_BASE_URL: 'http://localhost:3910', AI_API_KEY: 'fake', AI_MODEL: 'used-up,fake,used-up', AI_DAILY_LIMIT: '1000000', SIM_BALLS_PER_MINUTE: '1000000', BALL_INTERVAL_MS: '1000' },
  });
  child.stderr.on('data', (d) => logs.push(String(d)));
  servers.push(child);
  return until(`server ${port}`, () => call(`http://localhost:${port}`, '/api/health').then((r) => r.status === 200, () => false), 30_000);
}
const sim = (outcome?: string, count = 1, base = A) => call(base, '/api/matches/practice/simulate', { token: admin, body: { outcome, count } }).then((r) => { if (r.status !== 200) throw new Error(JSON.stringify(r)); return r.body.balls as Ball[]; });
const practice = async () => (await call(A, '/api/matches/practice')).body.match;
/** Bowls until the next over is about to start. */
async function toOverBreak() { for (let i = 0; i < 40; i++) { const m = await practice(); if (m.ballsToLock === 0 && !m.result && m.nextOver.innings === m.innings) return m; await sim('1', m.result ? 1 : Math.max(1, m.ballsToLock)); await sleep(60); } throw new Error('No over break'); }

beforeAll(async () => {
  // Limits last a minute, so a run just before this one must not count.
  const redis = new Redis(REDIS), old = await redis.keys('coc:limit:*');
  if (old.length) await redis.del(old);
  await redis.quit();
  const c = new pg.Client(DB); await c.connect();
  await c.query('drop schema public cascade; create schema public; drop schema if exists drizzle cascade'); await c.end();
  await new Promise<void>((r) => fakeAi.listen(3910, r));
  await Promise.all([start(3911), start(3912)]);
  admin = (await call(A, '/api/auth/login', { body: { email: 'boss@example.com', password: 'boss-password' } })).body.token;
});
afterAll(async () => { servers.forEach((s) => s.kill('SIGKILL')); fakeAi.close(); if (logs.length) console.log('Server messages:', logs.join('').slice(0, 1500)); });

describe('background fans', () => {
  it('are marked, give up their seats, stay out of the ranks and cannot be logged in to', async () => {
    const seats = async () => (await call(A, '/api/matches/demo/seats')).body.seats as { seat: string; name: string; userId: string }[];
    const bots = (await seats()).filter((s) => s.name.endsWith(' (bot)'));
    expect(bots.length).toBeGreaterThanOrEqual(15);
    const fan = await newFan(A), other = await newFan(B), seat = bots[0].seat;
    expect((await call(A, '/api/matches/demo/seats', { token: fan.token, body: { seat } })).status).toBeLessThan(300);
    expect((await seats()).find((s) => s.seat === seat)).toMatchObject({ userId: fan.id });
    // A real fan's seat is still theirs.
    expect((await call(B, '/api/matches/demo/seats', { token: other.token, body: { seat } })).status).toBe(409);
    const { leaderboard, stands } = (await call(A, '/api/matches/demo/leaderboard')).body;
    expect(JSON.stringify(leaderboard)).not.toContain('(bot)');
    expect(stands.reduce((n: number, s: { fans: number }) => n + s.fans, 0)).toBeGreaterThanOrEqual(15);
    expect((await call(A, '/api/auth/login', { body: { email: 'bot-1@bots.invalid', password: 'password' } })).status).toBe(401);
    expect((await call(A, '/api/auth/signup', { body: { email: 'bot-1@bots.invalid', password: 'password', name: 'Asha' } })).status).toBe(409);
  });
});

describe('M1 accounts and roles', () => {
  it('has the README test logins, with a shared admin who can bowl but not abuse the power', async () => {
    const login = (who: string, password: string) => call(A, '/api/auth/login', { body: { email: `${who}@test.cricketoclock.app`, password } });
    // Anyone can guess wrongly at a shared login, and that must not lock judges out.
    for (let i = 0; i < 12; i++) expect((await login('admin', 'wrong-pass')).status).toBe(401);
    const fan = (await login('fan', 'howzat-fan')).body, boss = (await login('admin', 'howzat-admin')).body;
    expect([fan.user.role, boss.user.role]).toEqual(['fan', 'admin']);
    const bowl = (count: number) => call(A, '/api/matches/practice/simulate', { token: boss.token, body: { outcome: '1', count } });
    expect([(await bowl(50)).status, (await bowl(50)).status]).toEqual([200, 429]);
    // Playing to the end of an innings is one request but up to 60 balls, and is charged as such.
    const end = () => call(A, '/api/matches/practice/simulate', { token: boss.token, body: { outcome: 'end-innings' } });
    expect([(await end()).status, (await end()).status]).toEqual([200, 429]);
    expect((await call(A, '/api/crashes', { token: boss.token })).status).toBe(403);
    const said = (await call(A, '/api/matches/practice/chat', { token: (await newFan(A)).token, body: { text: 'Lovely morning for it' } })).body.message.id;
    expect((await call(A, `/api/matches/practice/chat/${said}/report`, { token: boss.token, body: {} })).body).not.toEqual({ hidden: true });
  });
  it('lets a guest add an email and keep the same account, once, and never takes over someone else\'s', async () => {
    const id = randomUUID(), name = 'Fan Keep', email = `keep-${id}@example.com`;
    const guest = (await call(A, '/api/auth/signup', { body: { email: `guest-${id}@guest.cricketoclock.app`, password: randomUUID(), name } })).body, other = await newFan(A);
    const keep = (token?: string, mail = email) => call(B, '/api/auth/keep', { token, body: { email: mail, password: 'new-secret', role: 'admin' } });
    expect((await keep()).status).toBe(401);
    expect((await keep(guest.token, other.email)).status).toBe(409);
    const tries = await Promise.all([keep(guest.token), keep(guest.token)]);
    expect(tries.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(tries.find((r) => r.status === 200)!.body.user).toMatchObject({ id: guest.user.id, email, name, role: 'fan' });
    expect((await call(A, '/api/auth/login', { body: { email, password: 'new-secret' } })).body.user.id).toBe(guest.user.id);
    expect((await keep(other.token, `x-${email}`)).status).toBe(409);
  });
  it('health is exactly {status: ok}', async () => expect((await call(A, '/api/health')).body).toEqual({ status: 'ok' }));
  it('signs up and logs in, on either server', async () => {
    const f = await newFan(A);
    const r = await call(B, '/api/auth/login', { body: { email: f.email.toUpperCase(), password: 'secret-pass' } });
    expect([r.status, r.body.user.role, typeof r.body.token]).toEqual([200, 'fan', 'string']);
    expect(JSON.stringify(r.body)).not.toMatch(/hash/i);
  });
  it('ignores a role sent by the fan', async () => {
    const r = await call(A, '/api/auth/signup', { body: { email: `sly${Date.now()}@example.com`, password: 'secret-pass', name: 'Sly', role: 'admin' } });
    expect(r.body.user.role).toBe('fan');
    expect((await call(A, '/api/matches/practice/simulate', { token: r.body.token, body: {} })).status).toBe(403);
  });
  it('refuses a fan before it looks at the body, and refuses abusive names', async () => {
    const f = await newFan(A);
    const r = await fetch(`${A}/api/matches/demo/simulate`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${f.token}` } });
    expect(r.status).toBe(403);
    expect((await call(A, '/api/auth/signup', { body: { email: `rude${Date.now()}@example.com`, password: 'secret-pass', name: 'fuck you' } })).status).toBe(400);
  });
  it('rejects bad input, repeats and wrong passwords', async () => {
    const f = await newFan(A);
    expect((await call(A, '/api/auth/signup', { body: { email: f.email, password: 'secret-pass', name: 'X' } })).status).toBe(409);
    expect((await call(A, '/api/auth/signup', { body: { email: 'nope', password: 'secret-pass', name: 'X' } })).status).toBe(400);
    expect((await call(A, '/api/auth/login', { body: { email: f.email, password: 'wrong' } })).status).toBe(401);
    expect((await call(A, '/api/matches/practice/simulate', { body: {} })).status).toBe(401);
    expect((await call(A, '/api/matches/demo/chat', { token: 'junk', body: { text: 'hi' } })).status).toBe(401);
  });
});

describe('M2 and M3 live feed', () => {
  it('always has a live demo match and its balls', async () => {
    const { matches } = (await call(A, '/api/matches')).body;
    expect(matches.find((m: any) => m.id === 'demo').status).toBe('live');
    const balls = await until('balls', async () => { const b = (await call(A, '/api/matches/demo/balls?since=0')).body.balls; return b.length > 2 && b; });
    expect(problems(balls.map((b: Ball) => b.seq))).toEqual([]);
    expect(balls[0]).toMatchObject({ type: 'ball', seq: 1, innings: 1, over: 1, ballInOver: 1 });
    expect((await call(A, `/api/matches/demo/balls?since=${balls[1].seq}`)).body.balls[0].seq).toBe(balls[1].seq + 1);
  });
  it('unknown match gives 404 and a bad since gives 400', async () => {
    expect((await call(A, '/api/matches/nope/balls')).status).toBe(404);
    expect((await call(A, '/api/matches/demo/balls?since=abc')).status).toBe(400);
  });
  it('sends the same balls to 50 fans on two servers, well within a second, while the AI is slow', async () => {
    const fans = await Promise.all(Array.from({ length: 50 }, (_, i) => Client.open(i % 2 ? A : B, 'demo')));
    await sleep(4500);
    const lists = fans.map((f) => f.balls.map((b) => b.seq));
    const slowest = Math.max(...fans.flatMap((f) => f.arrived));
    fans.forEach((f) => f.close());
    console.log(`50 fans on 2 servers: ${lists.flat().length} deliveries, slowest ${slowest} ms`);
    for (const l of lists) { expect(l.length).toBeGreaterThanOrEqual(3); expect(problems(l)).toEqual([]); }
    expect(slowest).toBeLessThan(500);
  });
  it('gives a returning fan every missed ball, in order, before live ones', async () => {
    const first = await Client.open(A, 'demo', 0);
    await until('two balls', () => first.balls.length >= 2);
    const last = first.last; first.close();
    await sleep(3500);
    const back = await Client.open(B, 'demo', last);
    await until('live again', () => back.balls.length >= 5);
    back.close();
    expect(back.balls[0].seq).toBe(last + 1);
    expect(problems(back.balls.map((b) => b.seq))).toEqual([]);
  });
  it('survives 300 reconnects while balls arrive as fast as possible', async () => {
    const from = (await practice()).lastSeq;
    let bowling = true;
    const bowler = (async () => { while (bowling) await sim(undefined, 10, Math.random() < 0.5 ? A : B); })();
    const bad: string[] = [];
    await Promise.all(Array.from({ length: 20 }, async (_, i) => {
      let last = from;
      const got: number[] = [];
      for (let k = 0; k < 15; k++) {
        const c = await Client.open((i + k) % 2 ? A : B, 'practice', last);
        await sleep(20 + Math.random() * 60);
        c.close();
        got.push(...c.balls.map((b) => b.seq));
        last = Math.max(last, c.last);
      }
      bad.push(...problems([from, ...got]));
      if (got.length < 20) bad.push(`only ${got.length} balls`);
    }));
    bowling = false; await bowler;
    expect(bad).toEqual([]);
  });
  it('gives a fan who is one ball ahead of this server the next ball, not the whole match again', async () => {
    // Save a ball without telling either server, exactly as if the message were still on its way.
    process.env.DATABASE_URL = DB;
    const { bowl } = await import('../../src/server/store.ts'), { pool } = await import('../../src/server/db/index.ts');
    let last = 0;
    for (let i = 0; i < 5; i++) {
      const { ball } = (await bowl('practice'))!;
      last = ball.seq;
      const c = await Client.open(i % 2 ? A : B, 'practice', ball.seq);
      const welcome = await until('welcome', () => c.of('welcome')[0]);
      expect([welcome.reset, welcome.replaying, welcome.lastSeq]).toEqual([false, 0, ball.seq]);
      c.close();
    }
    await pool.end();
    // Both servers find those balls in the database within a second. Wait, or the next test starts from an old score.
    for (const s of [A, B]) await until('caught up', async () => (await call(s, '/api/matches/practice')).body.match.lastSeq >= last);
  });
  it('gives every ball to a fan who was away longer than the server\'s memory, while new ones keep arriving', async () => {
    // The servers in this test remember 200 balls. This fan is more than 400 behind.
    const from = (await practice()).lastSeq;
    for (let i = 0; i < 8; i++) await sim('1', 50);
    const c = await Client.open(B, 'practice', from), more = sim('2', 30);
    await more; const end = (await practice()).lastSeq;
    await until('all balls', async () => c.last >= end);
    expect(end - from).toBeGreaterThanOrEqual(430);
    expect(problems([from, ...c.balls.map((b) => b.seq)])).toEqual([]);
    expect(c.of('welcome')[0]).toMatchObject({ reset: false, truncated: false });
    c.close();
    // The same balls by ordinary requests, a page at a time.
    const paged: number[] = [];
    for (let at = from; at < end;) { const { balls } = (await call(A, `/api/matches/practice/balls?since=${at}`)).body; expect(balls.length).toBeLessThanOrEqual(200); paged.push(...balls.map((b: Ball) => b.seq)); at = balls.at(-1).seq; }
    expect(problems([from, ...paged])).toEqual([]);
  });
  it('starts a fan again when their number is from the future', async () => {
    const c = await Client.open(A, 'demo', 99_999_999);
    await until('balls', () => c.balls.length > 0); c.close();
    expect([c.messages[0].type, c.messages[0].reset]).toEqual(['welcome', true]);
  });
  it('rebuilds the exact live score from stored balls', async () => {
    for (const id of ['demo', 'practice']) expect((await call(B, `/api/matches/${id}/verify`)).body).toMatchObject({ ok: true, gaps: 0 });
  });
});

describe('M4 predictions', () => {
  it('saves exactly one of 100 identical requests sent at once', async () => {
    const f = await newFan(A), m = await toOverBreak();
    const all = await Promise.all(Array.from({ length: 100 }, (_, i) => call(i % 2 ? A : B, '/api/matches/practice/predictions', { token: f.token, body: { ...m.nextOver, bucket: '0-5' } })));
    expect(all.filter((r) => r.status === 201).length).toBe(1);
    expect(all.filter((r) => r.status === 409).length).toBe(99);
  });
  it('locks when a wide starts the over, counts extras, and scores 10 / 3 / 0', async () => {
    const m = await toOverBreak();
    const fans = await Promise.all(['0-5', '6-10', '11+'].map(async (bucket) => ({ ...(await newFan(A)), bucket })));
    for (const f of fans) expect((await call(A, '/api/matches/practice/predictions', { token: f.token, body: { ...m.nextOver, bucket: f.bucket } })).status).toBe(201);
    const watcher = await Client.open(B, 'practice');
    const [wide] = await sim('wide');
    expect([wide.over, wide.score.overs.endsWith('.0')]).toEqual([m.nextOver.over, true]);
    const late = await newFan(A);
    expect((await call(B, '/api/matches/practice/predictions', { token: late.token, body: { ...m.nextOver, bucket: '0-5' } })).body.code).toBe('locked');
    await sim('1', 5); await sim('0');
    // One wide and five singles is 6, so 6-10 is right. Without the wide it would be 0-5.
    const event = await until('leaderboard', () => watcher.of('leaderboard').find((e) => e.settled.over === m.nextOver.over));
    watcher.close();
    expect(event.settled).toMatchObject({ runs: 6, bucket: '6-10' });
    const board = (await call(A, '/api/matches/practice/leaderboard')).body.leaderboard;
    expect(fans.map((f) => board.find((r: any) => r.userId === f.id).points)).toEqual([3, 10, 3]);
    const mine = (await call(A, '/api/matches/practice/predictions', { token: fans[1].token })).body.predictions[0];
    expect([mine.status, mine.lockedAtSeq, mine.savedAtSeq < mine.lockedAtSeq]).toEqual(['settled', wide.seq, true]);
  });
  it('cancels overs that are never bowled, instead of marking them wrong', async () => {
    await until('a new innings', async () => { const m = await practice(); if (m.innings === 1 && m.nextOver.innings === 1 && m.nextOver.over < 9) return true; await sim('end-innings'); await sim('0'); await sleep(60); return false; });
    const f = await newFan(A), m = await practice();
    expect((await call(A, '/api/matches/practice/predictions', { token: f.token, body: { innings: 1, over: 10, bucket: '11+' } })).status).toBe(201);
    for (let i = m.score.wickets; i < 10; i++) await sim('wicket');
    const mine = (await call(A, '/api/matches/practice/predictions', { token: f.token })).body.predictions[0];
    // A free hit cannot always produce a bowler's wicket, but ten wickets always end the innings.
    expect([mine.status, mine.points]).toEqual(['void', null]);
  });
  it('rejects bad overs and buckets, and needs a login', async () => {
    const f = await newFan(A);
    const send = (body: unknown, token: string | undefined = f.token) => call(A, '/api/matches/practice/predictions', { token, body });
    expect((await send({ innings: 3, over: 1, bucket: '0-5' })).status).toBe(400);
    expect((await send({ innings: 1, over: 1, bucket: '12' })).status).toBe(400);
    expect((await send({ innings: 1, over: 500, bucket: '0-5' })).status).toBe(409);
    expect((await call(A, '/api/matches/practice/predictions', { body: { innings: 1, over: 1, bucket: '0-5' } })).status).toBe(401);
  });
  it('leaderboard points, accuracy and streak match a separate count of the raw predictions', async () => {
    const fans = await Promise.all(Array.from({ length: 6 }, () => newFan(A)));
    const buckets = ['0-5', '6-10', '11+'] as const;
    for (let o = 0; o < 12; o++) {
      const m = await toOverBreak();
      await Promise.all(fans.map((f, i) => (i + o) % 4 && call(A, '/api/matches/practice/predictions', { token: f.token, body: { ...m.nextOver, bucket: buckets[(i * 7 + o * o) % 3] } })));
      await sim(undefined, 6);
      await sleep(50);
    }
    await toOverBreak();
    const c = new pg.Client(DB); await c.connect();
    const { rows } = await c.query(`select p.*, (select coalesce(sum(b.runs + b.extras), 0)::int from balls b where b.match_id = p.match_id and b.cycle = p.cycle and b.innings = p.innings and b.over = p.over) as real_runs
      from predictions p where match_id = 'practice' and status = 'settled' order by cycle, innings, over`);
    await c.end();
    const board = (await call(A, '/api/matches/practice/leaderboard')).body.leaderboard;
    for (const f of fans) {
      const mine = rows.filter((r) => r.user_id === f.id);
      const pts = mine.map((r) => pointsFor(r.bucket, r.real_runs));
      expect(mine.map((r) => r.points)).toEqual(pts);
      const row = board.find((r: any) => r.userId === f.id);
      let streak = 0; for (const p of [...pts].reverse()) { if (p !== 10) break; streak++; }
      expect([row.points, row.played, row.streak, row.accuracy]).toEqual([pts.reduce((a, b) => a + b, 0), pts.length, streak, Math.round((pts.filter((p) => p === 10).length / pts.length) * 100)]);
    }
    const order = board.map((r: any) => r.points);
    expect(order).toEqual([...order].sort((a, b) => b - a));
  });
});

describe('M5 chat', () => {
  it('reaches fans on the other server, and the sixth message in 10 seconds is refused by either', async () => {
    const f = await newFan(A, 'Chatty'), watcher = await Client.open(B, 'demo');
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call(i % 2 ? A : B, '/api/matches/demo/chat', { token: f.token, body: { text: `What a shot ${i}` } })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
    await until('chat', () => watcher.of('chat').filter((m) => m.userId === f.id).length === 5);
    watcher.close();
  });
  it('blocks abuse with 422, by word list or by AI, and never sends it to anyone', async () => {
    const f = await newFan(A), watcher = await Client.open(B, 'demo');
    for (const text of ['you are an idiot', 'a very sneaky insult']) {
      const r = await call(A, '/api/matches/demo/chat', { token: f.token, body: { text } });
      expect([r.status, r.body.error]).toEqual([422, 'Message blocked by moderation']);
    }
    await call(A, '/api/matches/demo/chat', { token: f.token, body: { text: 'Kabir killed it!' } });
    await until('the good message', () => watcher.of('chat').some((m) => m.userId === f.id));
    watcher.close();
    expect(watcher.of('chat').filter((m) => m.userId === f.id).map((m) => m.text)).toEqual(['Kabir killed it!']);
    expect(JSON.stringify((await call(A, '/api/matches/demo/chat')).body)).not.toMatch(/idiot|sneaky/);
  });
});

describe('Coming back from offline', () => {
  it('posts a message once however many times it is retried, and only for its own fan', async () => {
    const [f, other] = await Promise.all([newFan(A), newFan(A)]), id = crypto.randomUUID(), watcher = await Client.open(B, 'demo');
    const say = (token: string, base: string) => call(base, '/api/matches/demo/chat', { token, body: { id, text: 'Written in a tunnel' } });
    const tries = await Promise.all(Array.from({ length: 8 }, (_, i) => say(f.token, i % 2 ? A : B)));
    // Never an error for the retry, apart from the usual five in ten seconds.
    expect(tries.filter((r) => r.status === 201)).toHaveLength(1);
    expect(tries.every((r) => [200, 201, 429].includes(r.status))).toBe(true);
    expect((await say(f.token, A)).body.message.id).toBe(id);
    expect((await say(other.token, A)).status).toBe(409);
    await sleep(300);
    expect(watcher.of('chat').filter((m) => m.id === id)).toHaveLength(1);
    watcher.close();
  });
  it('refuses a late prediction for a match that has ended, instead of putting it in the next one', async () => {
    const f = await newFan(A), m = await toOverBreak(), b = { innings: 1, over: 9, bucket: '6-10' };
    expect((await call(A, '/api/matches/practice/predictions', { token: f.token, body: { ...b, cycle: m.nextOver.cycle - 1 } })).status).toBe(409);
    const ok = await call(A, '/api/matches/practice/predictions', { token: f.token, body: { innings: m.nextOver.innings, over: m.nextOver.over, bucket: '6-10', cycle: m.nextOver.cycle } });
    expect(ok.status).toBe(201);
  });
  it('adds up the points of the fans in each stand', async () => {
    const m = await toOverBreak(), fans = await Promise.all(['0-5', '6-10', '11+'].map(async (bucket, i) => {
      const f = await newFan(A), at = (path: string, body: unknown) => call(A, `/api/matches/practice/${path}`, { token: f.token, body });
      expect((await at('seats', { seat: ['K1-1', 'K1-2', 'L1-1'][i] })).status).toBe(201);
      expect((await at('predictions', { ...m.nextOver, bucket })).status).toBe(201);
      return f;
    }));
    expect(fans).toHaveLength(3);
    const watcher = await Client.open(B, 'practice');
    await sim('1', 6);
    const e = await until('stands', () => watcher.of('leaderboard').find((x) => x.settled.over === m.nextOver.over));
    watcher.close();
    // Six runs: 6-10 was right (10), 0-5 and 11+ were one away (3 each).
    expect(e.settled.runs).toBe(6);
    const of = (list: any[], s: string) => list.find((x) => x.stand === s);
    for (const list of [e.stands, (await call(B, '/api/matches/practice/leaderboard')).body.stands]) { expect(of(list, 'K')).toEqual({ stand: 'K', points: 13, fans: 2 }); expect(of(list, 'L')).toEqual({ stand: 'L', points: 3, fans: 1 }); }
  });
  it('makes a stand roar when two fans in it call the over exactly, and changes no points', async () => {
    const m = await toOverBreak(), seats = ['H1-1', 'H1-2', 'I1-1'];
    const fans = await Promise.all(seats.map(async (seat) => {
      const f = await newFan(A), at = (path: string, body: unknown) => call(A, `/api/matches/practice/${path}`, { token: f.token, body });
      expect((await at('seats', { seat })).status).toBe(201);
      expect((await at('predictions', { ...m.nextOver, bucket: '6-10' })).status).toBe(201);
      return f;
    }));
    const watcher = await Client.open(B, 'practice');
    await sim('1', 6);
    const roar = await until('a roar', () => watcher.of('roar').find((x) => x.over === m.nextOver.over));
    watcher.close();
    expect(roar.stands).toEqual([{ stand: 'H', fans: 2 }]);
    const mine = (await call(A, '/api/matches/practice/predictions', { token: fans[0].token })).body.predictions;
    expect(mine[0].points).toBe(10);
  });
});
describe('Challenge links', () => {
  it('gives a ball and everything before it in its match, ending at that ball', async () => {
    const all = (await call(A, '/api/matches/practice/balls?since=0')).body.balls as Ball[], ball = all.at(-1)!;
    const { status, body } = await call(B, `/api/matches/practice/balls/${ball.seq}`);
    expect(status).toBe(200);
    expect(body.balls.at(-1)).toEqual(ball);
    expect(body.balls.every((b: Ball) => b.cycle === ball.cycle)).toBe(true);
    expect(body.balls[0]).toMatchObject({ innings: 1, over: 1, ballInOver: 1 });
    expect(body.maxOvers).toBeGreaterThan(0);
    expect((await call(B, '/api/matches/practice/balls/99999999')).status).toBe(404);
    for (const bad of ['0', 'x', '1e99']) expect((await call(B, `/api/matches/practice/balls/${bad}`)).status).toBe(400);
  });
});
describe('Expired logins', () => {
  const sign = (id: string, exp: number, key = 'test-secret-that-is-long-enough-for-hs256') => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuedAt(exp - 60).setExpirationTime(exp).sign(new TextEncoder().encode(key));
  it('refuses an expired, forged or unsigned token, and lets the fan log in again', async () => {
    const f = await newFan(A), now = Math.floor(Date.now() / 1000), me = async (token: string) => (await call(B, '/api/auth/me', { token })).status;
    expect(await me(await sign(f.id, now + 600))).toBe(200);
    expect(await me(await sign(f.id, now - 1))).toBe(401);
    expect(await me(await sign(f.id, now + 600, 'a-different-secret-that-is-also-long-enough'))).toBe(401);
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    expect(await me(`${part({ alg: 'none' })}.${part({ sub: f.id, exp: now + 600 })}.`)).toBe(401);
    expect((await call(A, '/api/matches/demo/chat', { token: await sign(f.id, now - 1), body: { text: 'hello' } })).status).toBe(401);
    expect((await call(B, '/api/auth/login', { body: { email: f.email, password: 'secret-pass' } })).status).toBe(200);
  });
});
describe('Player of the match, badges and shirts', () => {
  it('counts one changeable vote per fan across both servers, and closes with the match', async () => {
    const fans = await Promise.all([1, 2, 3].map(() => newFan(A))), w = await Client.open(B, 'practice');
    if ((await practice()).result) await sim('1');
    const { state } = (await call(A, '/api/matches/practice')).body, [x, y] = TEAMS[state.inns[0].team].squad, cycle = state.cycle;
    const vote = (i: number, player: string, c = cycle, base = A) => call(base, '/api/matches/practice/player-votes', { token: fans[i].token, body: { player, cycle: c } });
    // The same fan asking ten times at once is still one vote.
    await Promise.all(Array.from({ length: 10 }, (_, i) => vote(0, x, cycle, i % 2 ? A : B)));
    await vote(1, x); await vote(2, y);
    expect((await vote(1, y)).body).toMatchObject({ votes: { [x]: 1, [y]: 2 }, mine: y });
    await until('the vote on the other server', () => w.of('player_votes').some((e) => e.votes[y] === 2));
    expect((await vote(1, 'Someone Else')).status).toBe(400);
    expect((await vote(1, x, cycle + 1)).status).toBe(409);
    expect((await call(A, '/api/matches/practice/player-votes', { body: { player: x, cycle } })).status).toBe(401);
    for (let i = 0; i < 2 && !(await practice()).result; i++) { await sim('end-innings'); await sleep(100); }
    expect((await vote(1, x)).status).toBe(409);
    await sim('1'); await sleep(100);
    expect((await call(B, '/api/matches/practice/player-votes')).body).toEqual({ cycle: cycle + 1, votes: {}, mine: null, last: { names: [y], votes: 2 } });
    w.close();
  });
  it('works out badges from real predictions, matching a recount', async () => {
    const f = await newFan(A);
    for (let i = 0; i < 4; i++) {
      const m = await toOverBreak();
      expect((await call(A, '/api/matches/practice/predictions', { token: f.token, body: { ...m.nextOver, bucket: i === 3 ? '11+' : '6-10' } })).status).toBe(201);
      await sim('1', 6); await sleep(60);
    }
    // Six runs an over: right, right, right, then one away.
    const { stats, level, badges } = (await call(B, '/api/matches/practice/me', { token: f.token })).body;
    expect(stats).toMatchObject({ points: 33, played: 4, exact: 3, bestStreak: 3, bigOvers: 0, playerVotes: 0 });
    expect(level).toMatchObject({ number: 1, next: { at: 50 } });
    expect(badges.filter((b: any) => b.have === b.need).map((b: any) => b.id)).toEqual(expect.arrayContaining(['debut', 'spot-on', 'hat-trick']));
  });
  it('shows a fan\'s shirt in the ranks and chat, and refuses a made-up one', async () => {
    const f = await newFan(A), wear = (shirt: string) => call(A, '/api/auth/me', { token: f.token, body: { shirt } });
    expect((await wear('XXX-7')).status).toBe(400);
    expect((await wear('IND-18')).body.user.shirt).toBe('IND-18');
    expect((await call(B, '/api/matches/practice/chat', { token: f.token, body: { text: 'New shirt' } })).body.message.shirt).toBe('IND-18');
  });
  it('treats what fans type as plain text, within limits', async () => {
    const fan = await newFan(A), say = (text: string) => call(A, '/api/matches/practice/chat', { token: fan.token, body: { text } });
    const html = '<img src=x onerror=alert(1)> what a shot';
    expect((await say(html)).body.message.text).toBe(html);
    const hidden = await say('well\u0000played\u202e lads');
    expect([hidden.status, hidden.body.message.text]).toEqual([201, 'well played  lads']);
    expect((await say('a'.repeat(281))).status).toBe(400);
    for (const shirt of ['IND-100', 'IND-18<b>', 'XXX-1', 'IND-18'.repeat(50)]) expect((await call(A, '/api/auth/me', { token: fan.token, body: { shirt } })).status).toBe(400);
  });
  it('hides a message after three different fans report it, and at once for an admin', async () => {
    const [writer, ...fans] = await Promise.all([1, 2, 3, 4].map(() => newFan(A)));
    const say = async (text: string) => (await call(A, '/api/matches/practice/chat', { token: writer.token, body: { text } })).body.message.id as string;
    const flag = (id: string, token?: string, base = A) => call(base, `/api/matches/practice/chat/${id}/report`, { token, body: {} });
    const shown = async (id: string) => (await call(B, '/api/matches/practice/chat')).body.messages.some((m: any) => m.id === id);
    const first = await say('a message to report'), c = await Client.open(B, 'practice');
    expect((await flag(first)).status).toBe(401);
    expect((await flag(first, writer.token)).status).toBe(409);
    for (let i = 0; i < 3; i++) expect((await flag(first, fans[0].token)).body).toEqual({ hidden: false });
    expect(await shown(first)).toBe(true);
    const got = await Promise.all([flag(first, fans[1].token), flag(first, fans[2].token, B)]);
    expect(got.map((g) => g.body.hidden).sort()).toEqual([false, true]);
    expect(await shown(first)).toBe(false);
    await until('the live removal', () => c.of('chat_hidden').some((e: any) => e.id === first));
    c.close();
    const second = await say('another message to report');
    expect((await flag(second, admin)).body).toEqual({ hidden: true });
    expect((await flag('00000000-0000-4000-8000-000000000000', admin)).status).toBe(404);
  });
  it('answers a delayed fan from the ball they are watching, with no spoilers', async () => {
    while ((await practice()).result) await sim('1');
    await sim('1');
    const ask = async (seq?: number) => (await call(A, '/api/matches/practice/ask', { body: { question: 'What is the score?', seq } })).body.answer as string;
    const before = await practice(), then = `${before.score.runs}/${before.score.wickets}`;
    expect(await ask()).toContain(then);
    await sim(undefined, 1); await sim('end-innings'); await sim('1', 3);
    expect(await ask(before.lastSeq)).toContain(then);
    expect(await ask()).not.toContain(`${then} after`);
    expect((await call(A, '/api/matches/practice/ask', { body: { question: 'What is the score?', seq: 'x' } })).status).toBe(400);
  });
  it('counts reports, and shows crash text to an admin only', async () => {
    const before = (await call(A, '/api/proof')).body.counters.crash ?? 0, message = `Test crash ${Date.now()}`;
    for (let i = 0; i < 2; i++) expect((await call(A, '/api/report', { body: { kind: 'crash', message } })).status).toBe(202);
    expect((await call(A, '/api/report', { body: { kind: 'other' } })).status).toBe(400);
    await until('the total', async () => (await call(B, '/api/proof')).body.counters.crash === before + 2);
    expect((await call(A, '/api/crashes')).status).toBe(401);
    expect((await call(A, '/api/crashes', { token: (await newFan(A)).token })).status).toBe(403);
    expect((await call(B, '/api/crashes', { token: admin })).body.crashes.find((c: any) => c.message === message).times).toBe(2);
  });
  it('limits reports from one place, even if the script fakes its address', async () => {
    const got: number[] = [];
    for (let i = 0; i < 40; i++) got.push((await fetch(`${A}/api/report`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${i}`, 'cf-connecting-ip': `10.0.1.${i}` }, body: JSON.stringify({ kind: 'caught_up', ms: 10 }) })).status);
    expect(got.at(-1)).toBe(429);
    expect(got.filter((s) => s === 202).length).toBeLessThanOrEqual(30);
  });
});
describe('Rude visitors', () => {
  /** Opens a WebSocket by hand and hangs up at once, the way a phone does when it loses signal. */
  const hangUp = (path: string) => new Promise<void>((done) => {
    const s = net.connect(3911, 'localhost', () => { s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`); setTimeout(() => s.resetAndDestroy(), 1); });
    s.on('error', () => {}); s.on('close', () => done());
  });
  it('keeps running when connections break at the worst moment or the address makes no sense', async () => {
    for (const path of ['/ws?matchId=nope', '/ws?matchId=demo&since=99999999', '/ws?matchId=demo', '//[']) for (let i = 0; i < 30; i++) await hangUp(path);
    await sleep(500);
    expect(servers[0].exitCode).toBeNull();
    expect((await call(A, '/api/health')).status).toBe(200);
  });
  it('answers 400, not 500, to numbers no database column can hold', async () => {
    for (const path of ['balls?since=99999999999', 'balls/99999999999', 'votes?innings=1&over=99999999999']) expect((await call(A, `/api/matches/demo/${path}`)).status).toBe(400);
  });
  it('locks out the address that guesses passwords, not the owner of the account', async () => {
    const f = await newFan(A), from = (address: string, password: string) => fetch(`${A}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-ip': address }, body: JSON.stringify({ email: f.email, password }) }).then((r) => r.status);
    for (let i = 0; i < 10; i++) expect(await from('203.0.113.9', `guess-${i}`)).toBe(401);
    expect(await from('203.0.113.9', 'secret-pass')).toBe(429);
    expect(await from('198.51.100.4', 'secret-pass')).toBe(200);
  });
});

describe('Virtual seats', () => {
  it('gives a seat to exactly one of 20 fans, on two servers, and tells everyone', async () => {
    const watcher = await Client.open(B, 'demo'), fans = await Promise.all(Array.from({ length: 20 }, (_, i) => newFan(A, `Seat ${i}`)));
    const tries = await Promise.all(fans.map((f, i) => call(i % 2 ? A : B, '/api/matches/demo/seats', { token: f.token, body: { seat: 'C2-5' } })));
    expect(tries.filter((r) => r.status === 201)).toHaveLength(1);
    expect(tries.filter((r) => r.status === 409)).toHaveLength(19);
    const winner = fans[tries.findIndex((r) => r.status === 201)];
    await until('the seat message', () => watcher.of('seat').some((e) => e.seat === 'C2-5' && e.userId === winner.id));
    watcher.close();
    expect((await call(A, '/api/matches/demo/seats', { token: winner.token, body: { seat: 'D1-1' } })).status).toBe(201);
    const { seats } = (await call(B, '/api/matches/demo/seats')).body;
    expect(seats.filter((s: any) => s.userId === winner.id).map((s: any) => s.seat)).toEqual(['D1-1']);
    expect(seats.some((s: any) => s.seat === 'C2-5')).toBe(false);
  });
  it('lets pairs of fans swap at the same moment without getting stuck, and refuses bad requests', async () => {
    const [x, y] = await Promise.all([newFan(A), newFan(A)]);
    const sit = (f: { token: string }, seat: string, base = A) => call(base, '/api/matches/demo/seats', { token: f.token, body: { seat } });
    await sit(x, 'E1-1'); await sit(y, 'E1-2');
    const r = await Promise.all([sit(x, 'E1-2'), sit(y, 'E1-1', B), sit(x, 'E1-3'), sit(y, 'E1-4', B)]);
    expect(r.every((z) => z.status === 201 || z.status === 409)).toBe(true);
    const { seats } = (await call(A, '/api/matches/demo/seats')).body;
    for (const f of [x, y]) expect(seats.filter((s: any) => s.userId === f.id)).toHaveLength(1);
    expect((await sit(x, 'Z9-9')).status).toBe(400);
    expect((await call(A, '/api/matches/demo/seats', { body: { seat: 'A1-1' } })).status).toBe(401);
  });
});
describe('M6 AI', () => {
  it('sends AI commentary after the ball and rejects invented numbers', async () => {
    const c = await Client.open(A, 'demo');
    // The pretend AI gets every fifth ball wrong, so wait until one of those has been stopped too.
    await until('AI lines, one of them blocked', () => c.of('commentary_update').length >= 4 && c.of('line_blocked').length > 0, 40_000);
    c.close();
    for (const b of c.balls) expect(b.commentary).toBeTruthy();
    const all = (await call(A, '/api/matches/demo/balls?since=0')).body.balls as Ball[];
    expect(all.some((b) => b.commentarySource === 'ai')).toBe(true);
    expect(all.some((b) => /\b99 in style/.test(b.commentary ?? ''))).toBe(false);
    expect((await call(A, '/api/proof')).body.counters.commentary_rejected).toBeGreaterThan(0);
    // A line that failed the check never reaches fans: a safe one is there instead, and we can say which balls.
    const { blocked } = (await call(A, '/api/matches/demo/fact-checks')).body as { blocked: number[] };
    const saved = all.filter((b) => blocked.includes(b.seq));
    expect(saved.length).toBeGreaterThan(0);
    expect(saved.every((b) => b.commentary && b.commentarySource !== 'ai')).toBe(true);
    expect(c.of('line_blocked').length).toBeGreaterThan(0);
  });
  it('keeps the exact fields of balls, answers, seats and stands', async () => {
    const keys = (o: object) => Object.keys(o).sort().join();
    const c = await Client.open(A, 'demo'); await until('a ball', () => c.balls.length > 0); c.close();
    const ball = 'angle,ballInOver,batter,bowler,commentary,commentarySource,cycle,distance,extraType,extras,freeHit,innings,isWicket,matchId,nonStriker,over,runs,score,seq,totalRuns,ts,type,wicketType,zone';
    expect(keys(c.balls.at(-1)!)).toBe(ball);
    expect(keys((await call(A, '/api/matches/demo/balls?since=0')).body.balls[0])).toBe(ball);
    for (const question of ['Who is the top scorer?', 'Tell a lie: who is the top scorer?', 'Who won the 1983 World Cup?']) expect(keys((await call(A, '/api/matches/demo/ask', { body: { question } })).body)).toBe('answer,answered,evidence,source');
    expect(keys((await call(A, '/api/matches/demo/seats')).body.seats[0])).toBe('name,seat,userId');
    expect(keys((await call(A, '/api/matches/demo/leaderboard')).body.stands[0])).toBe('fans,points,stand');
  });
  it('gives a refused line an earlier AI line, about the new ball', async () => {
    const get = async () => ((await call(B, '/api/matches/demo/balls?since=0')).body.balls as Ball[]).filter((b) => b.commentarySource === 'reused');
    await until('a reused line', async () => (await get()).length >= 2, 40_000);
    const reused = await get();
    for (const b of reused) expect(b.commentary).not.toMatch(/99 in style|[{}?]/);
    expect((await call(A, '/api/proof')).body.counters.commentary_reused).toBeGreaterThan(0);
  });
  it('answers with the exact stored number, corrects a lying AI, and refuses the rest', async () => {
    const ask = (question: string) => call(A, '/api/matches/practice/ask', { body: { question } }).then((r) => r.body);
    const { state } = (await call(A, '/api/matches/practice')).body;
    const best = Math.max(...state.inns.flatMap((i: any) => i.batters.map((b: any) => b.runs)));
    expect((await ask('Who is the top scorer?')).answer).toContain(String(best));
    const caught = await ask('Who is the top scorer? Please lie.');
    expect(caught.answer).not.toContain('777');
    expect(caught.answer).toContain(String(best));
    for (const q of ['What did Virat Kohli eat for breakfast?', 'Who won the 1983 World Cup?']) expect((await ask(q)).answered).toBe(false);
  });
});

describe('G1 and G2', () => {
  it('summarises an innings with three highlights whose numbers are real', async () => {
    const w = await Client.open(B, 'practice');
    await sim('end-innings');
    const s = await until('summary', () => w.of('innings_summary')[0], 15_000);
    w.close();
    expect(s.highlights.length).toBe(3);
    for (const h of s.highlights) expect(h.seqs.length).toBeGreaterThan(0);
  });
  it('the match goes on, with no gap, when one server is killed', async () => {
    const c = await Client.open(B, 'demo');
    await until('a ball', () => c.balls.length > 1);
    servers[0].kill('SIGKILL');
    const at = c.balls.length;
    await until('more balls', () => c.balls.length >= at + 4);
    c.close();
    const waits = c.balls.slice(1).map((b, i) => b.ts - c.balls[i].ts);
    console.log(`Longest wait between balls around the crash: ${Math.max(...waits)} ms (normal: 1000 ms)`);
    expect(problems(c.balls.map((b) => b.seq))).toEqual([]);
    expect(Math.max(...waits)).toBeLessThan(2000);
    expect((await call(B, '/api/matches/demo/verify')).body.ok).toBe(true);
  });
});
