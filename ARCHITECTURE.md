# Architecture

One idea holds this app together: **a match is only a numbered list of balls.** The score, the scorecard, the win chance and "what if" replays are all worked out from that list by one function. If the list is right, everything is right.

## The parts

```mermaid
flowchart LR
  fan["Fans' browsers<br/>Next.js, React"] -- "HTTPS and WebSocket" --> caddy["Caddy<br/>free HTTPS, shares visitors"]
  caddy --> a1["App server 1<br/>pages, API, WebSocket"]
  caddy --> a2["App server 2<br/>the same program"]
  a1 <--> pg[("Postgres<br/>the truth")]
  a2 <--> pg
  a1 <--> redis[("Redis<br/>messages between servers, rate limits")]
  a2 <--> redis
  a1 -. "after the ball has gone out" .-> ai["Groq<br/>wording only"]
  a2 -.-> ai
```

Both app servers do the same job. Either can bowl the next ball, so neither is special and either can stop.

| Folder | What is in it |
|---|---|
| `src/engine` | Cricket rules, simulator, prediction points, win chance. No database, no clock, no internet, so it runs the same in the server, the browser and the tests |
| `src/server` | API, WebSocket, database, login, limits, AI |
| `src/components`, `src/lib` | Screens, the browser's live feed, the offline outbox, the drawings |
| `src/shared` | Types, teams and seats used by both sides |

## The life of one ball

```mermaid
sequenceDiagram
  participant S as Either server
  participant P as Postgres
  participant R as Redis
  participant F as Every fan
  participant AI as AI model
  S->>P: Lock the match row
  Note over S,P: Too soon since the last ball? Stop here. The other server bowled it.
  S->>P: Save ball and score, lock or score predictions, all or nothing
  S->>R: Here is ball 812
  R->>F: Both servers send it, with a built-in line of commentary
  S-->>AI: Write a line for this ball
  AI-->>S: A line
  S->>S: Check every number, name and place in it
  S-->>F: Better wording (commentary_update), or an earlier line if the check fails
```

The ball never waits for the AI. If the AI is slow, wrong or switched off, fans still get the ball at once.

## How a fan never misses a ball

1. Every ball has a number, `seq`, that goes up by one.
2. The browser remembers the last number it has. After a lost connection it asks for `/ws?matchId=demo&since=812`.
3. The server sends the missed balls and adds the fan to the live list in one step with nothing awaited (`join` in `src/server/hub.ts`). Node.js runs one thing at a time, so no new ball can slip in between.
4. If Redis loses a message, a server notices the gap in the numbers and reads the database. It also checks once a second in case nothing arrives.
5. If the gap is older than the 1,500 balls in memory, `longJoin` sends the older ones from the database first, a page at a time, then finishes with the same single step.
6. If the fan is ahead of the server they land on, the server reads the database first.

## How predictions stay fair

Bowling a ball takes an exclusive lock on the match row. Saving a prediction takes a shared lock on the same row. So a prediction is saved either fully before the over's first ball or not at all. A unique rule in the database allows one per fan per over, even if 100 identical requests arrive together.

## Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes
  users ||--o{ seats : "sits in"
  users ||--o{ player_votes : casts
  matches ||--o{ balls : "is made of"
  matches ||--o{ predictions : "are about"
  matches ||--o{ innings_summaries : has
  matches ||--o{ match_results : has
  chat_messages ||--o{ chat_reports : gets
  matches { text id PK
    jsonb state "quick copy of the score"
    int last_seq
    timestamp last_ball_at }
  balls { text match_id PK
    int seq PK
    int cycle "which run of the match"
    int innings
    int over
    int runs
    int extras
    bool is_wicket
    text commentary }
  predictions { uuid id PK
    uuid user_id FK
    int cycle
    int innings
    int over
    text bucket
    int points }
  users { uuid id PK
    text email UK
    text password_hash
    text role }
```

The rules that matter live in the database, so no bug in our code can break them:

| Rule | How |
|---|---|
| No two balls with one number | `balls` primary key: match, seq |
| One prediction per fan per over | Unique: fan, match, cycle, innings, over |
| One fan per seat, one seat per fan | Primary key, plus a unique rule |
| One vote per fan per match, one report per fan per message | Primary keys |

`matches.state` is a copy, kept so that a server starts quickly. `GET /api/matches/:id/verify` rebuilds the score from the balls and compares the two. Smaller tables (`settings`, `crashes`, `push_subscriptions`) are in `src/server/db/schema.ts`.

## Where the AI is, and isn't

Code works out every fact. The AI only chooses words, and code checks those words before anyone sees them.

| Job | What the AI gets | If it fails |
|---|---|---|
| Commentary | One ball's data | An earlier line that fits, or the built-in one |
| Ask | A numbered list of facts from the scorebook. It must say which it used | Our own rules pick the fact |
| Chat check | One message | Word rules decide |
| Innings summary | Three highlights that code has chosen | The highlights in plain words |

## What happens when something breaks

| What breaks | What fans see |
|---|---|
| One app server | They reconnect to the other and get what they missed. It bowls the next ball |
| Redis | Servers find new balls in the database, up to a second later. Rate limits are counted on each server |
| The database is damaged | `deploy/backup.sh restore` puts back the copy made before the last update |
| Postgres | The match pauses. Pages show the last score and say so. It carries on when the database is back |
| Only the WebSocket, blocked by the fan's network | Balls arrive by ordinary requests every 2 seconds. A real connection is tried again now and then |
| The AI | Built-in and library lines, and answers from the scorebook. Chat is judged by our word rules and a small model that runs inside the server |
| The fan's internet | The saved score, scorecard and Ask still work. Chat and predictions wait on the phone |

## Trade-offs

| We chose | We gave up |
|---|---|
| One program for pages, API and WebSocket | Scaling each part on its own. One is much simpler to run and explain |
| One small server in Mumbai for everything | If that whole machine fails, the site is down. For a real launch: a managed Postgres and app servers in two zones |
| Recent balls kept in memory, 1,500 of them | An older gap is read from the database, a page at a time and four fans at once, so it takes a little longer |
| Both servers may try to bowl, and a lock picks one | A wasted check now and then, in exchange for no "leader" to elect or lose |
| Limits on free AI, spread through the day | A fresh AI line on every ball |
| Simulated cricket with invented players | Real matches. A real feed would be a second `BallSource` in `src/server/source.ts` and leave the rest as it is |

At about 10 times the fans, add app servers, since they share nothing but Postgres and Redis. The first thing to give way would be the leaderboard query after each over, which should then be stored instead of worked out.

[DECISIONS.md](DECISIONS.md) has the smaller choices, everything that broke, and what we turned down.
