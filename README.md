# Cricket O'Clock

**It's always cricket o'clock.** A live, ball-by-ball cricket match centre with predictions, fan chat and an AI that can't make up a number. Built for the Krikbuzz Live brief (India AI Open 2026, Full Stack Developer, Build).

> **Live link:** https://13-200-76-138.sslip.io

![Cricket O'Clock on a phone](docs/screens.png)

The match is simulated, runs all day and never ends. Countries are real, players are invented.

## Try it in two minutes

Open the live link and follow the **Judge tour** under the score on every tab:

1. **Predict an over.** Tap a range, then **Play as a guest**. Wait for the over to finish and read your receipt.
2. **Pull the plug.** The connection is cut for 10 seconds, then you're told exactly what you missed. Send a chat message while it's cut, and a green badge shows when the server accepts it.
3. **Play this ball.** Face the delivery the batter just faced and see how much your shot would have swung the match.
4. **Trick the AI.** One tap asks "Who won the 1983 World Cup?" and shows it refused. Ask has more trick questions to try.
5. **See the proof.** Run the 50-fan test in your own browser.

Just below the tour, **Match my TV** holds back every spoiler. In **My seat**, take a seat and watch the next ball from there.

## What makes it different

**Play this ball.** The batter gets out, so you face the same ball. Your timing decides the shot, then your browser rebuilds the match to that moment and plays it out 1,000 times with your shot and 1,000 times with the real one. You see how much your shot would have changed the match. It works because a match here is only a list of balls, so any moment can be rebuilt exactly. **If only…** does the same for any ball in the commentary.

**Challenge a friend.** After your shot you get a card with the swing and a link. The link opens that exact ball for a friend, even after the match has ended. Their browser replays your shot too, so nobody can fake a result in the link.

**Your seat in the stadium.** 336 free virtual seats. You watch the live match from your seat's angle, with the ball flying where the data says it went, beside the fans who took seats near you. Up to 20 bots fill a quiet ground. Each has "(bot)" in its name, gives its seat up to a real fan, stops chatting while people talk, and never appears in the prediction ranks. `BOTS=0` turns them off. Two fans can never get the same seat, even on two servers.

**It keeps working without internet.** The scorecard, stadium, Play this ball, If only and Ask all run on the phone. Chat and predictions wait on the phone and are sent when you return. The server still decides: a prediction that arrives after its over began is refused, and you are told.

**Battle of the stands.** Fans who sit in the same stand add their prediction points together, starting fresh every match. Share a link and a friend lands in your stand. When two or more fans (bots included) in a stand call an over exactly, the stand roars: a wave runs along it on the Stadium map. It is only for show; the points stay 10, 3 and 0.

**Vote, badges and your own shirt.** Fans choose the player of the match. Badges and levels are worked out from settled predictions each time, so they can't be faked or disagree with the points.

| Common complaint about cricket apps | What we did |
|---|---|
| Ads during the big moment | No ads |
| Alerts and scores that spoil a delayed stream | **Match my TV** holds everything back by up to 90 seconds |
| "Did I miss a ball?" | Numbered balls, a gap-free catch-up, and a message saying what you missed |
| AI that invents facts | Code works out every number. The AI only chooses words, and code checks them |
| Hard to follow without looking | **Radio mode** speaks every ball; screen readers hear the big moments |

## Run it

To put it online on AWS with one template, see [deploy/README.md](deploy/README.md).

With Docker (two servers, Postgres and Redis):

```bash
docker compose up --build
```

Then open http://localhost:3000. Without Docker you need Node 22 and Postgres:

```bash
cp .env.example .env && npm ci && npm run build && node --env-file=.env --import tsx src/server/index.ts
```

It works without an AI key: every ball gets a built-in line, and Ask answers from the scorebook. Set `AI_API_KEY` (Gemini, Groq or OpenRouter) for AI wording. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to create the admin account; there is no default password.

## How it works

```
 simulator ──► one database transaction ──► Redis ──► every server ──► every fan
               lock match row                         (memory of         (WebSocket)
               save ball + new score                   recent balls)
               lock and score predictions                  ▲
                      │                                    │ later, as a separate message
                      └──► AI wording ──► fact check ──────┘
```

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

**The four promises, and the code that keeps them**

- **No missed ball.** A ball is saved before it is sent. When a fan returns, sending the missed balls and joining the live list happen in one uninterrupted step (`join` in `hub.ts`), so no ball can fall in between.
- **Fair predictions.** Bowling a ball and saving a prediction lock the same database row. A prediction is either before the over's first ball or refused. A unique rule in the database allows one per fan per over.
- **AI never slows the match.** The ball goes out first with a built-in line. AI wording follows as its own message, or not at all.
- **AI never invents.** Each line is checked for numbers, names, places and events that aren't in the ball's data, and thrown away if it fails.

## API

The contract from the brief, plus a few extras. Errors look like `{ "error": "..." }`.

| Address | Notes |
|---|---|
| `GET /api/health` | `{"status":"ok"}` |
| `POST /api/auth/signup`, `/login` | `{token, user}`. The role is always `fan`, whatever is sent |
| `POST /api/auth/keep` | `{email, password}`. Turns a guest into a full account with the same points. 409 if the email is taken |
| `GET /api/matches` | Includes `demo`, with `nextOver` for predictions |
| `GET /api/matches/:id/balls?since=<seq>` | Oldest first. Holds the newest 1,500 (over an hour); older gaps get the newest 1,500 |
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
| `GET /api/matches/:id/verify` | Rebuilds the score from stored balls and compares |

Choices where the brief was open: "3 for the next one" means the bucket beside the right one. Wides, no-balls and byes count towards the over. A chase won mid-over is scored on the runs made. Overs never bowled are cancelled, not marked wrong.

## Tests

| Command | What it proves |
|---|---|
| `npm test` | Cricket rules over 3,000 random matches, every figure checked again by a second scorer written differently, win chance against real outcomes, moderation and AI checks |
| `npm run test:contract` | The whole brief from outside, on two servers: 300 reconnects under load, 100 predictions at once, a server killed mid-match, an AI that is slow and lies |
| `npm run test:live -- https://your-link` | The exact contract on a running site: routes, status codes, and a WebSocket held open, cut and resumed |
| `node tests/phone.cjs https://your-link` | 320 and 375 px screens, a lost seat, expired messages, no TV spoilers, one match turning into the next |
| `BASE_URL=... npm run test:load` | Many fans, a fifth cut off and returned, every ball counted |
| `BASE_URL=... npm run eval` | Ask accuracy, including trick questions |
| `npm run eval:ai` | A real AI model in all four jobs. Set the `AI_` values first |
| `node tests/browser.cjs <address>` | A real browser through lost signal, an expired login and a phone clock five hours wrong (needs Playwright) |
| `node tests/a11y.cjs <address>` | WCAG A and AA checks on every screen, both themes (needs Playwright) |

Measured on one development machine, so without internet delay: 1,000 fans with 200 cut off, 5,000 deliveries, none missed or repeated, slowest 25 ms.

Real AI, tested on Groq's free plan. Its limit is per model, so three are used:

| Model | Used for | Commentary lines that passed the checks | Ask | Insults blocked, friendly messages blocked by mistake |
|---|---|---|---|---|
| Qwen 3.8 27B | Ask and chat | 13 of 15 | 14 of 14 | 28 of 28, 0 of 32 |
| GPT-OSS 120B | Commentary, summaries | 12 of 15 | 14 of 14 | 8 of 8, 0 of 12 |
| GPT-OSS 20B | Commentary, summaries | 14 of 15 | 14 of 14 | 8 of 8, 2 of 12 |

A line that doesn't pass is replaced by an earlier AI line or the built-in one. The Qwen chat numbers add a second set of 40 harder messages in English, Hindi and Hinglish, with clearer instructions. The other two saw only the first set, with the older instructions. Its 2 test summaries both passed.

These are small tests. Run `npm run eval:ai` to measure your own model; `AI_PER_MINUTE=8` keeps it inside a free plan.

On a simulated slow phone and connection, the score appears in about 2.7 seconds and the page doesn't jump while loading (layout shift under 0.02).

## Known limits

- Real cricket data is not connected. The simulator is the only source.
- Win chance is fitted to our simulator, so it is an estimate for this match, not for real cricket.
- The chat word rules were tuned on our own phrases. Real chat will be harder; the AI check helps but isn't perfect.
- The AI check catches wrong numbers, names, places and events. It can't judge style, so an odd sentence can still get through.
- Play this ball and If only are for fun. They never change the real score or the leaderboard, and the result is our simulator's estimate, good to about 3 points.
- Fresh AI lines are written only while someone is watching, within a daily limit (`AI_DAILY_LIMIT`). On Groq's free plan that is about an hour of every-ball lines a day. A quarter can be used at once and the rest opens through the day; when it runs short, wickets and boundaries get the fresh lines first. Every other ball gets a line from a library of more than 300, written with AI before launch, or an earlier fresh one. Names, place and score are filled in from the ball and checked again. A paid plan removes the limit.
- The chat filter (word rules, then AI) got 40 of 40 hard messages right in our last test with the AI on. Without the AI, the word rules caught 7 of 20 new insults we had not written rules for, and more after we added rules, so new wording can still slip past them. Any fan can report a message: it disappears for them at once, and for everyone after three reports. An admin's report removes it at once. Three guest accounts could work together to hide a harmless message.
- Offline chat older than 15 minutes is not sent, and the fan is told. Taking a seat needs a connection.
- Voice questions need a browser with speech recognition. On iPhone, alerts need the app on the Home Screen.
- After more than an hour away, a fan gets the current match in full, not every ball in between.
- Balls and chat are deleted after 14 days to keep the database small. Points and results stay.

- A guest can add an email on their player card and keep every point. One who loses their login before that can't get the account back. We send no email, so there is no password reset. Browser reports on the Proof page are sent without a login, so someone could inflate them.
- A vote for player of the match needs a connection.

More: [design notes](docs/DESIGN.md) and [analytics events](docs/ANALYTICS.md). See [DECISIONS.md](DECISIONS.md) for why it is built this way, what broke, and where AI was and wasn't used.
