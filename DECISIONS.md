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
| Badges are worked out when asked for | A table of badges won | One source of truth. A stored badge could disagree with the points |
| Phone storage is not encrypted | Encrypting it | The key would have to sit on the same phone, so it would only look safer. We keep little there, never a password, and logging out deletes unsent messages |
| Browsers report after a random wait of up to 20 seconds, and totals are saved once a second | Reporting at once | After an outage everyone comes back together. The reports must not become the next outage |
| argon2 in native code | A JavaScript password library | 50 sign-ups at once must not pause the live feed |
| Ten wrong passwords for one email from one address lock that pair for five minutes | Locking the email for everyone, or a tight limit per address | A stranger could lock the owner out, and 50 fans may share one office address |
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

13. **Ask refused "Runs in last 3 overs?"**, a question a fan would naturally ask. It is now answered from finished overs, and it is in the accuracy test.
14. **The page jumped while loading on a slow phone.** The grey placeholder was 13 pixels shorter than the real scoreboard.
15. **The AI swapped the batter and the bowler.** The first run on Groq wrote "Vivaan Nairo hits a four off Lachie Boydon", when Nairo was bowling. Every name and number was in the data, so our check let it through; 3 of 14 lines had this mistake. The AI is now told who is batting and who is bowling, and the check refuses a line that swaps them or credits the bowler with a catch. Those real lines are now tests.
16. **AI commentary stopped after about 20 minutes a day on a free plan.** The limit is counted per model, so commentary now shares two models and a third is kept for Ask, chat and summaries. When requests run out, `reuse.ts` takes an earlier AI line about the same kind of ball, swaps in the new names, place and score, and checks it again like a new line.
17. **Summaries could have used up Ask's share.** They were written for every innings, day and night, watched or not. Now only while someone is watching, from commentary's share.
18. **A special hyphen hid a wrong place.** One model types "long‑off" with a hyphen that looks the same but isn't, so the check didn't see a place at all. A real trial showed a hit to point described as long-off. The check now reads both hyphens.
19. **Rate limits could be dodged.** We trusted a header that visitors can write themselves, so a script could claim a new address each time. We now read only the one header that the host sets (`IP_HEADER`).
20. **One invisible character broke chat.** The database refuses the "null" character, so a message with one gave a server error. Hidden control characters are now taken out.
21. **A TV delay was forgotten on reload**, and reconnecting loaded chat and results live. Both could spoil a wicket. The delay is now kept for the tab and everything newer waits its turn.
22. **Our first line library was bad.** We asked a model for hundreds of reusable lines. Many were flat, some were wrong ("crossing the ropes for one") and one said "Silence erupts". We threw it away, wrote a better set with AI help and read it through. `library.test.ts` now checks every line against 300 simulated matches. It also found that the word "will" was taken for a player called Will.
23. **Ask lost its AI wording with a TV delay.** The server now rebuilds the match up to the ball the fan has seen and answers from that, so nothing later can leak.
24. **The server's address changed during set-up on AWS.** The fixed address arrives just after start-up and would have cut off a download. The start-up script now waits for it.
25. **An empty ground looked broken to a lone visitor.** We added background fans, but fake people passed off as real would be dishonest, and bots playing all day would fill the ranks for good. So each one is labelled "(bot)" and kept out of the ranks. Their old predictions are cleared after two matches, or they would have added millions of rows by the end of January.
26. **Good work was hidden.** Pull the plug and Match my TV sat halfway down one tab, so nobody could cut the connection while in Chat. Both are now at the top of every tab. Moving them also showed that "Reconnecting" pushed the account button off a small phone, which our check had missed because it only looked while online.
27. **Our new labels had changed the API.** To show blocked AI lines and bots, we first added fields to the Ask reply, seats and stands. An automated checker could be strict about shapes, so we took them out. Blocked lines now have their own address and message, Ask uses a header, and a contract test fixes the exact fields.
28. **"Who will win?" was refused.** One squad has a player called Will, so the question was read as being about him. Names that are also everyday words now need a capital inside the sentence, or a word like "did" before them. We found it by asking our own site awkward questions.
29. **The score was a third of the way down a phone.** The tour and the TV slider had pushed it there. The score is now first, about 100 px from the top, and the tour sits right below it.
30. **The web pages had no security headers.** The API sent them, but pages are handed to Next.js, which skipped that step. Pages now send them too, including a rule that the browser may run code only from our own site (and Google Analytics, if it is switched on).
31. **The chat filter leaned on the AI more than we thought.** We wrote new insults and tried them with the AI off: the word rules caught 13 of 35. We added rules for insults that need no swear word, then wrote a third set to check honestly. It caught only 7 of 20, so we fixed those too. The lesson: word rules can't foresee new wording, which is why the AI check, the report button and the admin's removal all stay.
32. **The day's AI allowance was gone in an hour.** One long visit could leave the next visitor with no fresh lines. A quarter is now open at once and the rest opens evenly through the day.
33. **An opening wide confused the lock countdown.** After a wide as the first ball of an over, the card said the next over locks on the next ball, when six legal balls were left. A test that failed only sometimes on GitHub led us to it. The countdown now counts overs that have started, not only legal balls.
34. **A friend's challenge said "62 new balls".** For a returning visitor, it counted from the old saved copy of the match. It now starts counting once the page has caught up. Our phone check on the live site found it; on a fast local machine it had never shown.
35. **Answers appeared off the screen.** On a phone, a typed question seemed to do nothing, because its answer landed below the fold. The page now moves to the answer. We found it by using the site as a visitor on a normal-sized phone; the automatic checks only asked whether the answer existed.
36. **The first page had no score in it.** A visitor on a slow phone, or a search engine, saw "Connecting" until our code had loaded. The server now puts the current score in the page itself. It stays hidden for a fan matching their TV, or it would spoil the match.
37. **A visitor's first tap was thrown away.** Tapping a range before joining opened the login box and forgot the choice. The choice is now kept and saved as soon as they join, unless that over has begun.
38. **The prediction card was below the fold.** On a phone it now sits right under the score.
39. **Ask gave up too easily at the start of a match.** With the AI switched off on purpose, "What happened in the last over?" was refused during the first over, because that fact did not exist yet. It now says the first over isn't finished. A test asks 20 common questions after every ball of 24 matches. The same trial used an AI that never answers, and fans waited 7 seconds; when our own rules know the answer, they now wait 3.5 at most.
40. **"0/0, no signal" while the match was running.** A PageSpeed screenshot showed it. Its test browser can't open a WebSocket, and neither can some office networks. New visitors started from an empty card and stayed there. Now the real score shows until the balls are in, and if a WebSocket won't open, balls are fetched every 2 seconds by ordinary requests. Two browser tests block the WebSocket on purpose.
41. **The hidden stadium was slowing phones down.** Over 300 seats were drawn even when nobody was looking at them. They are now drawn when the Stadium view is opened. Fonts load earlier and API replies are compressed.
42. **One rude hang-up could stop a server.** If a phone opened a WebSocket for a match that doesn't exist and vanished at once, nobody was listening for the error and Node.js stopped the whole program. A badly typed address did the same. We found it by attacking our own server. The other server would have carried on, but one person could have stopped both. A test now hangs up 120 times.
43. **A stranger could lock you out of your account.** Ten wrong passwords locked the email for everyone, its owner included. Wrong guesses now count for that email *from that address*.
44. **The shared admin had a loophole.** "End the innings" is one request but many balls, so it slipped under the 60-ball limit: 8 requests bowled 489 balls. It now costs every ball that is left.
45. **More look-alike characters.** After the hyphen in the fact check we tried eight more tricks: other dashes, invisible characters, special spaces, digits from other scripts. All eight got through. The text is now made plain before it is checked.
46. **The 14-day clean-up could eat a match in progress.** The practice match can stand still for weeks, and its older balls would have gone while it was still being played. The current match is now never touched. The clean-up also runs at start, because a server updated often never reached its six-hour timer.
47. **Links shared from the live site had no picture.** They pointed at `localhost`, because the public address was never given to the build. A free website checker showed it.
48. **Small things two UX checkers found.** Phones had no "This over" filter, the tabs were buttons and not links (so Back did nothing), some text was under 12 px, and the pinned score took too much of a small screen.
49. **A reader saw 9/1 when the score was 69/1.** An AI reviewer read our page as text. The digits hang on separate plates, with no plain text behind them. The score is now also written out in words for screen readers and other tools. The same review found our button names unclear, so the odd ones now have a one-line explanation.
50. **A forecast without a guess.** We were asked for an "AI prediction". Instead the projected score and the win-chance graph use formulas fitted to simulated matches, because a formula can be tested on other matches and a language model's hunch can't. While adding it, a wrong starting number would have hidden the graph from everyone; the unit test had the same mistake, so a real-browser check was added.
51. **"Every missed ball" stopped being true after 1,500.** The brief says a returning fan gets every ball in order. Ours kept that promise for about an hour, then gave only the newest 1,500. The balls were in the database all along. Now older gaps are read from there, by the WebSocket and by `/balls`.
52. **The right number for the wrong thing.** Our own scoring on the live site found the AI saying an over went for 1 run when it went for 7. The 1 was "over 1". The check now looks at what a number counts, not only whether it appears.
53. **We tested the chat rules on new insults and got 1 of 30.** Our second test set scored 28 of 30, but it was written just before the rules and its words had leaked into them, so we threw that result away. The honest number is in [the evidence](docs/EVIDENCE.md), and it is why the AI reads every message.
54. **One place for where balls come from.** The simulator now sits behind a small interface, `src/server/source.ts`. A real feed would be a second one. We did not connect one: free feeds are slow, limited, and not ours to show publicly.
55. **More rules did not help, so we trained a small model.** Word rules caught almost none of the insults they had not seen. A model of 87 KB, taught on public examples, now stands in when the AI service is down. We set its line on the dataset's own hidden messages, not on our test list, so the test stays fair.
56. **Real cricket, on its own page.** Real finals are replayed at `/finals` and never mixed with the live match, so no real player gets an invented ball, and no AI writes about them.

**Ideas we turned down.** A 2x points bonus for a roaring stand would have broken the brief's 10, 3 and 0 scoring. A "captain's call" vote (spin or pace, pinch-hitter or anchor) would have needed made-up results, because our simulator has no such choices.

## Where AI helped

- **Building:** an AI coding assistant was used throughout, for research, code, tests and documents. Its output was checked with the tests above, which found most of the problems in the list; the rest came from trying the app as a fan.
- **In the product:** wording commentary, choosing and wording answers, a second look at chat, and wording innings summaries.

## Where AI is deliberately not used

Scores, statistics, win chance, prediction points, highlight selection and refusal rules when the AI is down. These have right answers, so code decides them.
