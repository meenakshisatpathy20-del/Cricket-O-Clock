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
| Seat bookings take one short lock per ground | Locking single seats | Two fans swapping seats at the same moment could each wait for the other forever |
| Changed matches are replayed in the browser | On the server | 1,000 futures take a moment on a phone and cost the server nothing |
| Both versions of a changed match use the same luck | Fresh random numbers | The difference then comes from the ball, not from chance |
| Numbered balls and an ordered log | CRDTs (data that merges by itself) | CRDTs help when many people edit the same thing. Here only the server writes balls, so the order is already settled and a merge could only blur it |
| Redis messages between servers | Kafka | One ball every few seconds does not need it, and it would be one more thing to run and explain |
| Offline predictions are sent later, and judged by the server when they arrive | Accepting the phone's clock | A phone's clock can be changed, so a fan could predict an over after seeing it |
| Every message has an id made on the phone | Sending again and hoping | If the reply was lost but the message arrived, the retry returns the first message instead of posting twice |
| Commentary has its own share of the AI budget | One shared limit | A busy match could use up the requests that Ask and chat checks need |
| argon2 in native code | A JavaScript password library | 50 sign-ups at once must not pause the live feed |
| Login limit counts wrong passwords only | A limit per network address | 50 fans may share one office address |
| No default admin password | `admin123` | This repository is public |

## What broke, and the fix

1. **Win chance was overconfident.** A test compared it with real outcomes: when it said about 90%, teams won 71% of the time. It was fitted again on 5,000 simulated matches and is now tested on different ones.
2. **Wickets hardly mattered.** The same fitting showed that losing wickets barely changed who won. New batters now start slowly and the lower order is weaker.
3. **An invented "50" could pass the AI check.** The check allowed any number in the ball's data, and that included our own ball counter. The counter is no longer part of the allowed facts.
4. **Ask answered "How fast was the last ball?" with the last six balls.** The accuracy test caught it. Speed isn't in our data, so it now refuses.
5. **The load test reported missing balls at 1,000 fans.** The app was right and the test was wrong: it started listening just after the connection opened. It now listens from the first byte.
6. **Changing servers could replay the whole match.** A fan who had just seen ball 154 and reconnected to the other server, a moment before that server heard about 154, was treated as having a nonsense number. The reconnect test caught it on one run in several. That server now checks the database before deciding.
7. **Our pretend AI was too polite.** Tests used a stand-in AI. A small real model (Qwen 2.5, 3B) copied our labels, invented "a short ball", left the word "wide" out of a wide, and refused questions the scorebook could answer. The checks now need a line to say what happened, not only avoid what didn't, and Ask uses our own rules when the AI is too careful.
8. **Ask answered the question beside the one asked.** "Who scored the most?" got the team score. The rules were rewritten in order from most to least specific, with those questions kept as tests.
9. **The word filter missed 12 of 25 new insults.** We had tested it on the phrases it was built from. The rules were widened and tested on 20 more unseen ones: they caught 12 and wrongly blocked none. So word rules alone are not enough, and the AI checks each message too.
10. **A late prediction could land in the wrong match.** "Innings 1, over 9" written offline would have fitted the next match too. The browser now also sends which match it meant.
11. **A free AI plan would have run out in minutes.** We checked the provider's limits before launch: 100 requests a day. AI now writes only while someone is watching.
12. **Offline needed two visits.** Files loaded before the service worker started weren't saved. It now saves them itself on the first visit.

## Where AI helped

- **Building:** an AI coding assistant was used throughout, for research, code, tests and documents. Its output was checked with the tests above, which found most of the problems in the list; the rest came from trying the app as a fan.
- **In the product:** wording commentary, choosing and wording answers, a second look at chat, and wording innings summaries.

## Where AI is deliberately not used

Scores, statistics, win chance, prediction points, highlight selection and refusal rules when the AI is down. These have right answers, so code decides them.
