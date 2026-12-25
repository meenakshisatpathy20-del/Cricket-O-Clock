// Redis dies for ten seconds in the middle of a match, with fans on both servers. Nobody may miss, repeat or reorder a ball.
// npm run test:outage    needs redis-server, and an empty Postgres database in TEST_DATABASE_URL
import { type ChildProcess, spawn } from 'node:child_process';
import { call, Client, problems, sleep, until } from './helpers.ts';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://cricket:cricket@localhost:5432/cricket_test', A = 'http://localhost:3921', B = 'http://localhost:3922';
const all: ChildProcess[] = [];
const redis = () => { const p = spawn('redis-server', ['--port', '6399', '--save', '', '--appendonly', 'no'], { stdio: 'ignore' }); all.push(p); return p; };
for (const signal of ['exit', 'SIGINT', 'SIGTERM'] as const) process.on(signal, () => all.forEach((p) => p.kill('SIGKILL')));
let bus = redis();
await sleep(500);
for (const port of [3921, 3922]) {
  all.push(spawn('node', ['--import', 'tsx', 'src/server/index.ts'], { stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production', WEB: 'off', PORT: String(port), DATABASE_URL: DB, REDIS_URL: 'redis://localhost:6399', JWT_SECRET: 'outage-test-secret-that-is-long-enough', AI_API_KEY: '' } }));
  await until(`server ${port}`, () => call(`http://localhost:${port}`, '/api/health').then((r) => r.status === 200, () => false), 30_000);
}
const start = (await call(A, '/api/matches/demo')).body.match.lastSeq as number;
const fans = await Promise.all(Array.from({ length: 40 }, (_, i) => Client.open(i % 2 ? A : B, 'demo', start)));
await sleep(8000); const before = fans[0].last; bus.kill('SIGKILL'); console.log(`Redis stopped after ball ${before}`);
await sleep(10_000); const during = fans[0].last; bus = redis(); console.log(`Redis started again after ball ${during}`);
await sleep(10_000); const end = Math.min(...fans.map((f) => f.last));
const bad = fans.flatMap((f, i) => problems([start, ...f.balls.map((b) => b.seq)]).map((p) => `fan ${i}: ${p}`)), slowest = Math.max(...fans.flatMap((f) => f.arrived));
console.log(`40 fans on two servers, balls ${start + 1} to ${end}. Problems: ${bad.length}`, bad.slice(0, 5), `Slowest ball, Redis outage included: ${slowest} ms`);
process.exit(bad.length || during <= before || end <= during || slowest > 2500 ? 1 : 0);
