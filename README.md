<div align="center">

[![Cricket O'Clock: never misses a ball, never makes up a number. Three phones show the live match, a view from a seat, and a six hit by a fan](docs/cover.png)](https://13-200-76-138.sslip.io)

# Cricket O'Clock

**It's always cricket o'clock.** Somewhere, right now, a ball is being bowled.

### [▶ Watch the live match](https://13-200-76-138.sslip.io)

[![Tests](https://github.com/meenakshisatpathy20-del/Cricket-O-Clock/actions/workflows/tests.yml/badge.svg)](https://github.com/meenakshisatpathy20-del/Cricket-O-Clock/actions/workflows/tests.yml)

[See the proof](https://13-200-76-138.sslip.io/proof) · [Test logins](#test-logins) · [Architecture](ARCHITECTURE.md) · [Decisions and mistakes](DECISIONS.md)

</div>

## The match report

You're on a train. It's the last over. Nine needed off four.

The train goes into a tunnel.

When the signal comes back, the match is over. The score has jumped, somebody has won, and you have no idea how. Every cricket fan has lived this one.

I built Cricket O'Clock for the tunnel. It's a live, ball-by-ball match centre that remembers exactly where you were and hands you every ball you missed. While you're here you can call the next over, face a delivery yourself, pick a seat, shout with other fans, and ask the match anything. If it doesn't know, it says so.

It was built solo for the **Krikbuzz Live** brief in the India AI Open 2026 (Full Stack Developer, Build). The countries are real. The players and the live match are simulated, so there is a game on at any hour. For real cricket, [replay 19 real T20 World Cup finals](https://13-200-76-138.sslip.io/finals), ball by ball.

> **Judging, or just in a hurry?** Open the [live link](https://13-200-76-138.sslip.io) and follow the **Judge tour** under the score. Five taps, two minutes: predict an over, pull the plug, play a ball, trick the AI, see the proof.

**Scorecard:** [The over](#the-over-six-balls) · [How it works](#how-it-works) · [What went wrong](#what-went-wrong) · [Test logins](#test-logins) · [Feature status](#feature-status) · [Run it](#run-it) · [Tests](#tests) · [API](#api) · [AI usage log](#ai-usage-log) · [Known limits](#known-limits) · [What's next](#whats-next)

## The over: six balls

### Ball 1: lose your signal, not the match

<p align="center"><img src="docs/plug.gif" width="320" alt="A real recording: the signal drops, a yellow message says we've lost signal, then the match returns with You missed 4 balls, 1 run, 0 wickets, all caught up, nothing lost"></p>

That's a real recording, not a mock-up. The signal goes, the clock stops, and ten seconds later: *you missed 4 balls, 1 run, 0 wickets. Nothing lost.*

The trick is an old one: number everything. Every ball gets a number before it is sent. Your phone says "the last one I saw was 1,683" and gets everything after it, in order, once.

Offline, the scorecard, the stadium and even Ask keep working on the phone. Chat and predictions wait, and are sent when you return. The server still decides: a prediction that arrives after its over has begun is refused, and you're told why.

### Ball 2: call the over

![Two phones: a saved 6 to 10 prediction with its receipt, and the stadium map with every boundary drawn](docs/ball-2.png)

Tight, steady or fireworks? Pick 0–5, 6–10 or 11+ before the first ball. The right range is 10 points and the one beside it is 3. Your receipt names the ball it was saved after, so nobody can say you guessed late.

Fans in the same stand add their points together in the **Battle of the stands**. When two of them call an over exactly, their stand roars.

### Ball 3: think you'd have hit it?

![A phone showing You hit a SIX, and the chance of winning moving from 89% to 92%](docs/ball-3.png)

Everyone on the sofa would have played it better. Here's your chance. You face the same ball, and your timing decides the shot. Then your browser plays out the rest of the match 1,000 times with your shot and 1,000 times with the real one, and shows how far you'd have moved the result.

Send that exact ball to a friend and settle it. **If only…** does the same for any ball in the commentary: what if that wicket had been a six?

### Ball 4: the best seat in the house

![Two phones: the ground seen from a seat in Stand A, and the scorecard charts](docs/ball-4.png)

There are 336 free virtual seats, and the match is drawn from the angle of yours. Up to 20 bots keep a quiet ground company. Each one has "(bot)" in its name, gives up its seat to a real fan and never appears in the ranks.

The scorecard also shows **where the innings is heading** and **how the match swung**: the win chance after every ball, with the one ball that moved it most. Both are plain formulas fitted to 5,000 simulated matches and tested on others. At half way the forecast is typically about 9 runs out. No AI guesses.

Bigger screen? You get the whole ground.

![The match centre on a laptop, with the stadium, the live score and the commentary side by side](docs/desktop.png)

### Ball 5: an AI that knows when to leave it

![A phone where the question Who won the 1983 World Cup is stamped Not in the scorebook](docs/ball-5.png)

Good batters know which balls to leave. So does this AI. Code works out every number. The AI only chooses the words, and code checks those words before you see them. A line with a wrong name, number or place is thrown away and replaced.

Ask a question and it may use only a numbered list of facts from the scorebook. If the answer isn't there, you're told so instead of getting a guess. Go on, try to trick it.

### Ball 6: don't trust us, test us

![A phone on the Proof page after the 50-fan test: Perfect, every fan got every ball, once, in order](docs/ball-6.png)

Any README can say "fast and accurate". The [Proof page](https://13-200-76-138.sslip.io/proof) lets you check from your own browser: 50 live connections with 10 cut off on purpose, the scorecard rebuilt from every ball, and a live count of AI lines we threw away. Bad results are shown too.

### Over complete: what fans complain about, and what we did

| The complaint | Our answer |
|---|---|
| Ads during the big moment | No ads |
| Alerts that spoil a delayed stream | **Match my TV** holds everything back by up to 90 seconds |
| "Did I miss a ball?" | Numbered balls, and a message saying what you missed |
| AI that invents facts | Every line is checked against the ball |
| Hard to follow without looking | **Radio mode** speaks every ball, and screen readers hear the big moments |

## How it works

One idea holds it together: **a match is only a numbered list of balls.** The score, the scorecard, the win chance and the "what ifs" are all worked out from that list by one function.

```mermaid
flowchart LR
  bowl["Bowl a ball"] --> save["Save ball, score and<br/>prediction points together"] --> send["Send to every fan"]
  save --> ai["AI writes a line"] --> check{"Does it match<br/>the ball?"}
  check -- yes --> better["Fans see the better line"]
  check -- no --> keep["Keep a line that does"]
```

- **No missed ball.** A ball is saved before it is sent. When a fan returns, sending what they missed and joining the live list happen in one uninterrupted step.
- **Fair predictions.** Bowling a ball and saving a prediction lock the same database row, so a guess is either before the over or refused.
- **The AI never slows the match.** The ball goes first. Better words follow, or don't.
- **No WebSocket? Still live.** Some networks block live connections. Then the browser fetches new balls every 2 seconds.
- **Two servers, no boss.** Either can bowl the next ball. We stopped one in the middle of a match and the other carried on.

Built with Next.js, React, TypeScript, Fastify, plain WebSockets, Postgres and Redis. The diagrams, data model and trade-offs are in [ARCHITECTURE.md](ARCHITECTURE.md).

<details><summary><b>Where to find things in the code</b></summary>

| Part | File |
|---|---|
| Cricket rules, no database or clock | `src/engine/rules.ts` |
| What happens on each ball | `src/engine/simulator.ts` |
| Saving a ball, predictions, leaderboard | `src/server/store.ts` |
| Live connections and catch-up | `src/server/hub.ts` |
| Every API address | `src/server/api.ts` |
| AI wording and the fact check | `src/server/ai/` |
| The browser's live feed | `src/lib/feed.ts` |
| What was done offline, and sending it later | `src/lib/outbox.ts` |
| The hand-drawn match | `src/lib/sketch.ts` |
| Replaying a match with one ball changed | `src/engine/ifonly.ts` |
| Badges and levels, and the player shortlist | `src/engine/badges.ts`, `src/engine/impact.ts` |
| Seats, and the view from one | `src/shared/seats.ts`, `src/lib/seatview.ts` |

</details>

## What went wrong

Every innings has a few played-and-missed. The full list of 56 is in [DECISIONS.md](DECISIONS.md). My favourites:

- **A player called Will.** "Who will win?" was refused, because the app thought we were asking about him.
- **An overconfident forecast.** When it said 90%, teams won 71% of the time. It was fitted again on 5,000 simulated matches and is now tested against different ones.
- **One rude hang-up.** A phone that vanished at the wrong moment could stop a whole server. We found it by attacking our own site, and a test now does it 120 times.
- **An invisible hyphen.** One AI model types "long‑off" with a special hyphen, and a wrong fielding place slipped past our fact check.
- **A filter that looked better than it was.** Our chat rules passed every example we had written, then caught only 7 of 20 new insults. That's why the AI check and the report button stay.

## Test logins

| Who | Email | Password | Can do |
|---|---|---|---|
| Fan | `fan@test.cricketoclock.app` | `howzat-fan` | Everything a fan can |
| Admin | `admin@test.cricketoclock.app` | `howzat-admin` | Also force the next ball, from the panel on the Live tab or with `POST /api/matches/:id/simulate` |

Or tap **Play as a guest**. Both logins are shared and public on purpose, so the admin one is limited: about 60 simulated balls a minute on each server, no crash reports, and no removing a fan's message alone. The site owner has a separate admin account.

## Feature status

| Part of the brief | Status |
|---|---|
| Accounts, and fan and admin roles | Done |
| Always-live match, a ball at least every 3 seconds | Done |
| Live updates and catching up after a lost connection | Done, on two servers |
| Predict the over, points and leaderboard | Done |
| Fan chat with moderation and limits | Done |
| AI commentary, innings summaries and Ask the match | Done. Free AI plan, so not every line is fresh ([limits](#known-limits)) |
| Tests, Docker, one-command start, live link | Done |
| Extras: play the ball, if only, seats, stand battles, offline mode, push alerts, radio, TV delay | Done. Push alerts and voice need a browser that supports them |
| Real cricket data | Done as replays: 19 real T20 World Cup finals. The live match is simulated, on purpose |

## Run it

To put it online on AWS with one template, see [deploy/README.md](deploy/README.md).

With Docker (two servers, Postgres and Redis):

```bash
docker compose up --build
```

Then open http://localhost:3000. Without Docker you need Node 22 and Postgres:

```bash
cp .env.example .env    # every setting is explained inside
npm ci && npm run build && node --env-file=.env --import tsx src/server/index.ts
```

It works without an AI key: every ball gets a built-in line, and Ask answers from the scorebook. Set `AI_API_KEY` (Gemini, Groq or OpenRouter) for AI wording. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to create the admin account; there is no default password.

## Tests

| Command | What it proves |
|---|---|
| `npm test` | Cricket rules over 3,000 random matches, every figure checked again by a second scorer written differently, win chance against real outcomes, moderation and AI checks |
| `npm run test:contract` | The whole brief from outside, on two servers: 300 reconnects under load, 100 predictions at once, a server killed mid-match, an AI that is slow and lies |
| `npm run test:live -- https://your-link` | The exact contract on a running site: routes, status codes, and a WebSocket held open, cut and resumed |
| `node tests/phone.cjs https://your-link` | 320, 375 and 390 px screens, a lost seat, expired messages, no TV spoilers, one match turning into the next |
| `BASE_URL=... npm run test:load` | Many fans, a fifth cut off and returned, every ball counted |
| `BASE_URL=... npm run eval` | Ask accuracy, including trick questions |
| `npm run test:outage` | Redis killed for ten seconds mid-match, with fans on two servers |
| `npm run eval:ai` | A real AI model in all four jobs. Set the `AI_` values first |
| `node tests/browser.cjs <address>` | A real browser through lost signal, an expired login and a phone clock five hours wrong (needs Playwright) |
| `node tests/a11y.cjs <address>` | WCAG A and AA checks on every screen, both themes (needs Playwright) |

All of these run on GitHub for every push, except the load test, the Redis outage and the two AI checks. The live contract test runs there against a full copy of the AWS set-up.

**[Evidence](docs/EVIDENCE.md)** has the real output: live and local kept apart, with dates, settings and the results that weren't good.

Measured on one development machine, so without internet delay: 1,000 fans with 200 cut off, 5,000 deliveries, none missed or repeated, slowest 25 ms.

On a simulated slow phone and connection, the score appears in about 0.8 seconds, with the first paint. Lighthouse on a phone gives 90 to 97 for speed over several local runs, and 100 for accessibility, best practices and SEO.

<details><summary><b>How three real AI models did</b></summary>

Real AI, tested on Groq's free plan. Its limit is per model, so three are used:

| Model | Used for | Commentary lines that passed the checks | Ask | Insults blocked, friendly messages blocked by mistake |
|---|---|---|---|---|
| Qwen 3.8 27B | Ask and chat | 13 of 15 | 14 of 14 | 28 of 28, 0 of 32 |
| GPT-OSS 120B | Commentary, summaries | 12 of 15 | 14 of 14 | 8 of 8, 0 of 12 |
| GPT-OSS 20B | Commentary, summaries | 14 of 15 | 14 of 14 | 8 of 8, 2 of 12 |

A line that doesn't pass is replaced by an earlier AI line or the built-in one. The Qwen chat numbers add a second set of 40 harder messages in English, Hindi and Hinglish, with clearer instructions. The other two saw only the first set, with the older instructions. Its 2 test summaries both passed.

These are small tests. Run `npm run eval:ai` to measure your own model; `AI_PER_MINUTE=8` keeps it inside a free plan.

</details>

## API

<details><summary><b>Every address, and our choices where the brief was open</b></summary>

The contract from the brief, plus a few extras. Errors look like `{ "error": "..." }`.

| Address | Notes |
|---|---|
| `GET /api/health` | `{"status":"ok"}` |
| `POST /api/auth/signup`, `/login` | `{token, user}`. The role is always `fan`, whatever is sent |
| `POST /api/auth/keep` | `{email, password}`. Turns a guest into a full account with the same points. 409 if the email is taken |
| `GET /api/matches` | Includes `demo`, with `nextOver` for predictions |
| `GET /api/matches/:id/balls?since=<seq>` | Oldest first, from the database, up to 1,500 (over an hour) at a time. Ask again from the last `seq` for more. `since=0` gives the newest 1,500 |
| `WS /ws?matchId=<id>&since=<seq>` | Missed balls first, then live. Only real balls use `"type":"ball"`. No login needed |
| `POST /api/matches/:id/predictions` | `{innings, over, bucket}`. Overs count from 1, as in the ball messages. 409 once started or repeated. Optional `cycle` ties it to one match |
| `GET /api/matches/:id/leaderboard` | Points, streak, accuracy. Doesn't reset between matches |
| `GET /api/matches/:id/fact-checks` | Balls whose AI line was blocked. On Ask, the `x-fact-check` header says the same, so replies keep their exact fields |
| `GET /api/matches/:id/balls/:seq` | One ball and every ball before it in its match, for challenge links |
| `POST /api/matches/:id/chat` | 429 after 5 in 10 seconds, 422 for abuse. Optional `id` (a UUID) makes a retry safe |
| `GET`, `POST /api/matches/:id/seats` | `{seat: "C2-5"}`. 409 if taken. One seat per fan, held for 24 hours |
| `GET`, `POST /api/matches/:id/player-votes` | `{player, cycle}`. One changeable vote per fan. 409 once the match ends |
| `GET /api/matches/:id/me` | Your points, level and badges. `POST /api/auth/me` `{shirt: "IND-18"}` changes your shirt |
| `POST /api/report` | Browsers report crashes and catch-ups. Only an admin can read the text, at `GET /api/crashes` |
| `POST /api/matches/:id/ask` | `{answer, answered, evidence, source}` |
| `POST /api/matches/:id/simulate` | Admin only. `{outcome, count}`, for example `{"outcome":"6"}` |
| `POST /api/matches/:id/chat/:message/report` | Reports a message. Hidden for everyone after three fans, or one admin (not the shared test admin) |
| `GET /api/matches/:id/votes` | How fans called the over being bowled |
| `GET /api/proof` | The live totals on the Proof page |
| `GET /api/push/key`, `POST /api/matches/:id/push`, `POST /api/push/remove` | Wicket alerts, on and off |
| `GET /api/matches/:id/verify` | Rebuilds the score from stored balls and compares |

Choices where the brief was open: "3 for the next one" means the bucket beside the right one. Wides, no-balls and byes count towards the over. A chase won mid-over is scored on the runs made. Overs never bowled are cancelled, not marked wrong.

</details>

## Data and licences

- Real finals: [Cricsheet](https://cricsheet.org), Open Data Commons Attribution License. The files in `public/finals` are shortened copies.
- The small chat model learnt from [textdetox/multilingual_toxicity_dataset](https://huggingface.co/datasets/textdetox/multilingual_toxicity_dataset) (openrail++). The dataset is not in this repo, only what was learnt from it.

## AI usage log

AI was used heavily to build this, and this is the honest account.

| Work | What the AI did | What I did, and how it was checked |
|---|---|---|
| Research and plan | Read the brief, looked at other cricket apps, suggested ideas | Chose the name, the direction and what to leave out |
| Code | An AI coding assistant wrote most of it | Decided the features and look, tried the app and sent it back for changes. Checked by types, 220+ unit tests and contract tests on two servers |
| Cricket maths | Wrote the rules, then a second scorer in a different way | The two must agree on every figure over 3,000 random matches |
| Tests | Wrote them, including ones that attack our own API | They run on every push. They found most of the bugs in [DECISIONS.md](DECISIONS.md) |
| Look and wording | Drafts of screens and text | I asked for a light theme, then rejected the plain white one for a cricket ground |
| Commentary library | Wrote 300+ lines | An earlier set was poor and thrown away. A test checks each line against simulated matches |
| Set-up on AWS | Wrote the template | I created and run the server |
| Documents | Drafted them | Kept to what the code and tests show |

In the running app, AI words the commentary, answers and summaries, and takes a second look at chat. It never decides a score, a point or a fact. More in [DECISIONS.md](DECISIONS.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## Known limits

The main ones: the match is simulated, the win chance is an estimate for our simulator, and a free AI plan means not every line of commentary is fresh.

<details><summary><b>The full list</b></summary>

- The live match is simulated. Real cricket is on the [Real finals](https://13-200-76-138.sslip.io/finals) page, as replays of matches already played. A live feed would fill the small interface in `src/server/source.ts`; we did not connect one, because we found no free feed with every ball that we may show publicly.
- Win chance is fitted to our simulator, so it is an estimate for this match, not for real cricket.
- The chat word rules were tuned on our own phrases. Real chat will be harder; the AI check helps but isn't perfect.
- The AI check catches wrong numbers, names, places and events. It can't judge style, so an odd sentence can still get through.
- Play this ball and If only are for fun. They never change the real score or the leaderboard, and the result is our simulator's estimate, good to about 3 points.
- Fresh AI lines are written only while someone is watching, within a daily limit (`AI_DAILY_LIMIT`). On Groq's free plan that is about an hour of every-ball lines a day. A quarter can be used at once and the rest opens through the day; when it runs short, wickets and boundaries get the fresh lines first. Every other ball gets a line from a library of more than 300, written with AI before launch, or an earlier fresh one. Names, place and score are filled in from the ball and checked again. A paid plan removes the limit.
- The chat filter (word rules, then AI) got 40 of 40 hard messages right in our last test with the AI on. Without the AI, our word rules and small model caught 39 of 60 new insults that use no swear words, so while the AI is down more gets through ([the numbers](docs/EVIDENCE.md#does-the-chat-filter-work)). Any fan can report a message: it disappears for them at once, and for everyone after three reports. An admin's report removes it at once. Three guest accounts could work together to hide a harmless message.
- Offline chat older than 15 minutes is not sent, and the fan is told. Taking a seat needs a connection.
- Voice questions need a browser with speech recognition. On iPhone, alerts need the app on the Home Screen.
- A WebSocket replays up to 20,000 missed balls, about 14 hours. Further back, use `/balls` page by page, up to the 14 days we keep. The app itself opens the current match after about an hour away, because nobody wants to watch 1,500 old balls go by.
- There is no limit on how many live connections one address may open, because a whole office or college can share one. A real launch would need protection in front of the server.
- Balls and chat are deleted after 14 days to keep the database small. Points and results stay.
- A guest can add an email on their player card and keep every point. One who loses their login before that can't get the account back. We send no email, so there is no password reset. Browser reports on the Proof page are sent without a login, so someone could inflate them.
- A vote for player of the match needs a connection.
- The database is copied on the same server before each update (`deploy/backup.sh`). Losing the whole machine would lose those copies too.

</details>

## What's next

- Real match data in place of the simulator. Only one file would change its job.
- Commentary in Hindi and other Indian languages. Score questions in Hindi already work.
- Private leagues, so an office or a family can have its own table.
- A managed database and servers in two zones, before any real launch.

More: [architecture](ARCHITECTURE.md), [design notes](docs/DESIGN.md) and [analytics events](docs/ANALYTICS.md). See [DECISIONS.md](DECISIONS.md) for why it is built this way, what broke, and where AI was and wasn't used.

---

<div align="center">

**That's stumps. But the next match has already started.**

[▶ Take your seat](https://13-200-76-138.sslip.io)

</div>
