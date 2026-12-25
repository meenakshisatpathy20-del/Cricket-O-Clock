// Fans watch together, some are cut off and return, and every ball is counted.
// npm run test:load                               50 fans, this computer
// BASE_URL=https://... FANS=50 npm run test:load  the live link
import { Client, call, problems, sleep } from './helpers.ts';

const base = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, ''), FANS = Number(process.env.FANS ?? 50), CUT = Math.ceil(FANS / 5), SECONDS = Number(process.env.SECONDS ?? 20);
const start = (await call(base, '/api/matches')).body.matches.find((m: any) => m.id === 'demo').lastSeq as number;
// Every connection a fan has had. Client records messages from the first byte, so nothing slips past before we look.
const history: Client[][] = Array.from({ length: FANS }, () => []);
const seqs = (i: number) => history[i].flatMap((c) => c.balls.map((b) => b.seq));
async function join(i: number, since: number) { const c = await Client.open(base, 'demo', since); history[i].push(c); return c; }
const clients: Client[] = [];
for (let i = 0; i < FANS; i += 100) clients.push(...await Promise.all(Array.from({ length: Math.min(100, FANS - i) }, (_, k) => join(i + k, start))));
await sleep(SECONDS * 300);
for (let i = 0; i < CUT; i++) clients[i].close();
await sleep(SECONDS * 300);
for (let i = 0; i < CUT; i++) clients[i] = await join(i, seqs(i).at(-1) ?? start);
await sleep(SECONDS * 400);
clients.forEach((c) => c.close());
const logs = history.map((_, i) => seqs(i));
const end = Math.max(...logs.map((l) => l.at(-1) ?? 0)) - 1;
const bad = logs.flatMap((l, i) => [...problems([start, ...l]), ...((l.at(-1) ?? 0) < end ? [`stopped early at ${l.at(-1)}`] : [])].map((p) => `fan ${i}: ${p}`));
// A replayed ball is old on purpose, so only balls after the replay count for speed. Clocks can differ between computers.
const welcome = (c: Client) => c.of('welcome')[0];
const offset = Math.min(...history.flat().map((c) => c.welcomedAt - welcome(c).now));
const s = history.flat().flatMap((c) => c.arrived.slice(welcome(c).replaying)).map((v) => Math.max(0, v - offset)).sort((a, b) => a - b), pct = (p: number) => Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
console.log(`${new Date().toISOString()} ${base}, ${SECONDS} seconds`);
console.log(`${FANS} fans, ${CUT} cut off and returned, ${logs.flat().length} deliveries`);
console.log(`Problems (missed, repeated or out of order): ${bad.length}`, bad.slice(0, 5));
console.log(`Delivery time: middle ${pct(0.5)} ms, 95% within ${pct(0.95)} ms, 99% within ${pct(0.99)} ms, slowest ${pct(1)} ms`);
process.exit(bad.length || pct(1) > 1000 ? 1 : 0);
