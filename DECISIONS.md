# Decisions, mistakes and AI use

## Why it is built this way

| Decision | Instead of | Because |
|---|---|---|
| Score calculated from balls by one pure function | Running totals updated in many places | One place to be right. The same function runs in the browser, the server and the tests |
| Any server may bowl; a database row lock and a minimum gap let only one succeed | Choosing one "leader" server | Less code, and if a server dies the other bowls the next ball at once |
| Missed balls sent from memory in one uninterrupted step | Reading the database, then joining the live list | Reading takes time, and a ball bowled during it would be lost |
| Plain WebSocket | Socket.IO | The brief's tests connect to `/ws` directly |
| Every ball also checked against the database once a second | Trusting Redis | Redis may lose a message; the database doesn't |
| Predictions unique per (fan, match, cycle, innings, over) | Without `cycle` | The match loops, so "innings 1, over 1" comes round again |
| argon2 in native code | A JavaScript password library | 50 sign-ups at once must not pause the live feed |
| Login limit counts wrong passwords only | A limit per network address | 50 fans may share one office address |
| No default admin password | `admin123` | This repository is public |

## What broke, and the fix

1. **Win chance was overconfident.** A test compared it with real outcomes: when it said about 90%, teams won 71% of the time. It was fitted again on 5,000 simulated matches and is now tested on different ones.
2. **Wickets hardly mattered.** The same fitting showed that losing wickets barely changed who won. New batters now start slowly and the lower order is weaker.
3. **An invented "50" could pass the AI check.** The check allowed any number in the ball's data, and that included our own ball counter. The counter is no longer part of the allowed facts.
4. **Ask answered "How fast was the last ball?" with the last six balls.** The accuracy test caught it. Speed isn't in our data, so it now refuses.
5. **The load test reported missing balls at 1,000 fans.** The app was right and the test was wrong: it started listening just after the connection opened. It now listens from the first byte.
6. **Offline needed two visits.** Files loaded before the service worker started weren't saved. It now saves them itself on the first visit.

## Where AI helped

- **Building:** an AI coding assistant was used throughout, for research, code, tests and documents. Its output was checked with the tests above, which found every problem in the list.
- **In the product:** wording commentary, choosing and wording answers, a second look at chat, and wording innings summaries.

## Where AI is deliberately not used

Scores, statistics, win chance, prediction points, highlight selection and refusal rules when the AI is down. These have right answers, so code decides them.
