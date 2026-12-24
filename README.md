# Cricket O'Clock

**It's always cricket o'clock.** A live, ball-by-ball cricket match centre with predictions, fan chat and an AI that can't make up a number. Built for the Krikbuzz Live brief (India AI Open 2026, Full Stack Developer, Build).

> **Live link:** _added when deployed_

![Cricket O'Clock on a phone](docs/screens.png)

The match is simulated, runs all day and never ends. Countries are real, players are invented.

## Try it in two minutes

1. Open the live link. The match is already on.
2. Tap a range under **Runs in over…**, then **Play as a guest**. Wait for the over to finish and read your receipt.
3. Tap **Pull the plug**. The connection is cut for 10 seconds, then you're told exactly what you missed.
4. In **Ask**, try "Who is the top scorer?" and then "Who won the 1983 World Cup?"
5. Open **[/proof](src/components/Proof.tsx)** ("Don't trust us. Test us.") and run the 50-fan test in your own browser.

## What makes it different

| Common complaint about cricket apps | What we did |
|---|---|
| Ads during the big moment | No ads |
| Alerts and scores that spoil a delayed stream | **Match my TV** holds everything back by up to 90 seconds |
| "Did I miss a ball?" | Numbered balls, a gap-free catch-up, and a message saying what you missed |
| AI that invents facts | Code works out every number. The AI only chooses words, and code checks them |
| Hard to follow without looking | **Radio mode** speaks every ball; screen readers hear the big moments |

## Run it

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
| The hand-drawn match | `src/lib/sketch.ts` |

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
| `GET /api/matches` | Includes `demo`, with `nextOver` for predictions |
| `GET /api/matches/:id/balls?since=<seq>` | Oldest first. Holds the newest 1,500 (over an hour); older gaps get the newest 1,500 |
| `WS /ws?matchId=<id>&since=<seq>` | Missed balls first, then live. Only real balls use `"type":"ball"`. No login needed |
| `POST /api/matches/:id/predictions` | `{innings, over, bucket}`. Overs count from 1, as in the ball messages. 409 once started or repeated |
| `GET /api/matches/:id/leaderboard` | Points, streak, accuracy. Doesn't reset between matches |
| `POST /api/matches/:id/chat` | 429 after 5 in 10 seconds, 422 for abuse |
| `POST /api/matches/:id/ask` | `{answer, answered, evidence, source}` |
| `POST /api/matches/:id/simulate` | Admin only. `{outcome, count}`, for example `{"outcome":"6"}` |
| `GET /api/matches/:id/verify` | Rebuilds the score from stored balls and compares |

Choices where the brief was open: "3 for the next one" means the bucket beside the right one. Wides, no-balls and byes count towards the over. A chase won mid-over is scored on the runs made. Overs never bowled are cancelled, not marked wrong.

## Tests

| Command | What it proves |
|---|---|
| `npm test` | Cricket rules over 3,000 random matches, every figure checked again by a second scorer written differently, win chance against real outcomes, moderation and AI checks |
| `npm run test:contract` | The whole brief from outside, on two servers: 300 reconnects under load, 100 predictions at once, a server killed mid-match, an AI that is slow and lies |
| `BASE_URL=... npm run test:load` | Many fans, a fifth cut off and returned, every ball counted |
| `BASE_URL=... npm run eval` | Ask accuracy, including trick questions |
| `node tests/a11y.cjs <address>` | WCAG A and AA checks on every screen, both themes (needs Playwright) |

Measured on one development machine, so without internet delay: 1,000 fans with 200 cut off, 8,000 deliveries, none missed or repeated, slowest 28 ms.

## Known limits

- Real cricket data is not connected. The simulator is the only source.
- Win chance is fitted to our simulator, so it is an estimate for this match, not for real cricket.
- The chat word rules were tuned on our own phrases. Real chat will be harder; the AI check helps but isn't perfect.
- Voice questions need a browser with speech recognition. On iPhone, alerts need the app on the Home Screen.
- After more than an hour away, a fan gets the current match in full, not every ball in between.
- Balls and chat are deleted after 14 days to keep the database small. Points and results stay.

See [DECISIONS.md](DECISIONS.md) for why it is built this way, what broke, and where AI was and wasn't used.
