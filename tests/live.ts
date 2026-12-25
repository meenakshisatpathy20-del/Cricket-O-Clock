// Checks the exact contract on a running site, from outside, with no admin login. Run it on the live link:
//   npm run test:live -- https://your-link
// Chat and predictions use the practice match, so the live match's chat and table stay clean.
import { call, Client, newFan, sleep } from './helpers.ts';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, ''), seconds = Number(process.env.SECONDS_LIVE ?? 75);
let bad = 0;
const check = (name: string, ok: boolean, got?: unknown) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` | got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const at = (path: string, o?: Parameters<typeof call>[2]) => call(base, path, o);

const health = await at('/api/health');
check('GET /api/health is 200 with {status:"ok"}', health.status === 200 && health.body.status === 'ok', health);
const list = await at('/api/matches');
check('GET /api/matches includes demo', list.status === 200 && list.body.matches.some((m: any) => m.id === 'demo'), list);
check('an unknown match is 404', (await at('/api/matches/nope')).status === 404);
const page = await fetch(base), secure = base.startsWith('https');
check('the page tells the browser to run only our own code', (page.headers.get('content-security-policy') ?? '').includes("default-src 'self'"));
check('the page opens', page.status === 200 && (page.headers.get('content-type') ?? '').includes('text/html'), page.status);

const fan = await newFan(base, 'Link Check'), other = await newFan(base, 'Link Check');
const login = await at('/api/auth/login', { body: { email: fan.email, password: 'secret-pass' } });
check('login gives a token and a user', login.status === 200 && Boolean(login.body.token && login.body.user?.id), login);
check('a wrong password is 401', (await at('/api/auth/login', { body: { email: fan.email, password: 'wrong-pass' } })).status === 401);

const { lastSeq } = (await at('/api/matches/demo')).body.match, since = Math.max(0, lastSeq - 5);
const { body: { balls } } = await at(`/api/matches/demo/balls?since=${since}`);
check('balls?since= gives only newer balls, oldest first, with no gaps', balls.length >= 5 && balls.every((b: any, i: number) => b.seq === since + 1 + i), balls.map((b: any) => b.seq));

const m = (await at('/api/matches/practice')).body.match, P = '/api/matches/practice';
const guess = (over: { innings: number; over: number }, token?: string) => at(`${P}/predictions`, { token, body: { innings: over.innings, over: over.over, bucket: '6-10' } });
check('predicting without a login is 401', (await guess(m.nextOver)).status === 401);
const first = await guess(m.nextOver, fan.token), second = await guess(m.nextOver, fan.token);
check('a prediction is 201', first.status === 201, first);
check('a second one for the same over is 409', second.status === 409, second);
if (m.nextOver.over > 1) { const late = await guess({ innings: m.nextOver.innings, over: m.nextOver.over - 1 }, other.token); check('an over that has started is 409', late.status === 409, late); }
check('the leaderboard answers', Array.isArray((await at('/api/matches/demo/leaderboard')).body.leaderboard));

const say = (text: string, token?: string) => at(`${P}/chat`, { token, body: { text } });
check('chat without a login is 401', (await say('hello')).status === 401);
const rude = await say('you are a stupid idiot', other.token);
check('abuse is 422', rude.status === 422, rude);
const said: number[] = [];
for (let i = 0; i < 6; i++) said.push((await say(`good shot ${i + 1}`, fan.token)).status);
check('five messages pass and the sixth in 10 seconds is 429', said.slice(0, 5).every((s) => s === 201) && said[5] === 429, said);

const ask = await at('/api/matches/demo/ask', { body: { question: 'What is the score?' } });
check('ask gives an answer', ask.status === 200 && ask.body.answer.length > 5, ask);
check('simulate without a login is 401', (await at(`${P}/simulate`, { body: {} })).status === 401);
check('simulate as a fan is 403', (await at(`${P}/simulate`, { token: fan.token, body: {} })).status === 403);

// One long connection finds a proxy that closes quiet sockets; one drop finds a lost or repeated ball.
const c = await Client.open(base, 'demo', since), t0 = Date.now();
await sleep(seconds * 1000 / 2);
const middle = c.balls.at(-1)!.seq; c.close(); await sleep(8000);
const d = await Client.open(base, 'demo', middle);
await sleep(seconds * 1000 / 2);
const all = [...c.balls, ...d.balls].map((b) => b.seq), gaps = (x: Client) => { const seen = x.balls.map((b, i) => b.ts + x.arrived[i]).slice(x.messages.find((e) => e.type === 'welcome').replaying); return seen.slice(1).map((t, i) => t - seen[i]); };
const waits = [...gaps(c), ...gaps(d)];
check(`WebSocket${secure ? ' over TLS' : ''}: ${all.length} balls in ${Math.round((Date.now() - t0) / 1000)}s, cut once, none lost or repeated`, all[0] === since + 1 && all.every((s, i) => i === 0 || s === all[i - 1] + 1), all);
check(`never more than 3.5 seconds between live balls (longest ${Math.max(...waits)} ms of ${waits.length})`, waits.length > 5 && Math.max(...waits) < 3500, waits);
d.close();
console.log(bad ? `\n${bad} problem(s)` : '\nEverything in the contract works on this link.');
process.exit(bad ? 1 : 0);
