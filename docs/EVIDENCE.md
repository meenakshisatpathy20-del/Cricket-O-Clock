# Evidence

Real output, with the date, the place and the settings. **Live** means the public site on one AWS server in Mumbai, over the internet. **Local** means one development machine with 4 processors, so there is no internet delay in those numbers. Don't read a local number as a live one.

Except for the real finals, every match here is simulated. Run any command yourself; nothing needs a password except where it says so.

## Does a fan ever miss a ball?

| | Live, 50 | Live, 100 | Live, 200 | Live, 400 | Local, 300 |
|---|---|---|---|---|---|
| Code | `978c724` | `978c724` | `978c724` | `f370fe6` | `728741e` |
| Length | 30 s | 25 s | 25 s | 25 s | 30 s |
| Cut off and returned | 10 | 20 | 40 | 80 | 60 |
| Balls delivered | 750 | 1,600 | 4,600 | 14,400 | 3,600 |
| Missed, repeated or out of order | **0** | **0** | **0** | **0** | **0** |
| Half within | 11 ms | 14 ms | 16 ms | 21 ms | 9 ms |
| 95% within | 18 ms | 21 ms | 33 ms | 35 ms | 14 ms |
| 99% within | Not measured | 25 ms | 145 ms | 39 ms | 17 ms |
| Slowest | 22 ms | 39 ms | 148 ms | 200 ms | 18 ms |

All on 25 December 2026. Run it with `BASE_URL=https://13-200-76-138.sslip.io FANS=400 SECONDS=25 npm run test:load`.

**One live run failed.** An earlier run with 400 fans reported 369 problems: most fans stopped receiving balls before the end. It ran while the site was being updated, and each app server restarts during an update. The test's fans don't reconnect by themselves, as a browser does. We think that is the reason, but we have no log that proves it. Two more runs with 400 fans, after the update, had no problems.

Times are corrected for the difference between the two computers' clocks: the fastest message is taken as zero delay. So the live numbers show how even the delivery is, not the full trip from Mumbai. Expect the trip itself on top.

Harder cases, all local and all run on every push except the second:

| Case | Result |
|---|---|
| A fan more than 430 balls behind servers that remember only 200, while new balls arrive | Every ball, once, in order (`npm run test:contract`) |
| Redis killed for 10 seconds mid-match, 40 fans on two servers (`npm run test:outage`) | 0 problems, slowest ball 755 ms |
| 300 reconnects under load, and one of two servers killed mid-match | 0 problems (`npm run test:contract`) |
| Postgres emptied, then put back from a copy | Ball 33 before, ball 35 after: nothing lost, and the match carried on (on GitHub, in the `live-setup` job) |

## Is "Ask the match" right?

`npm run eval` asks 17 questions. The right answers are worked out separately from the raw balls. Ten are tricks it must refuse or not fall for.

| | Live, AI on, before the fix (`978c724`) | Live, AI on, after it (`f370fe6`) | Local, AI off |
|---|---|---|---|
| Right | 15 of 17 | **17 of 17** | 17 of 17 |
| Answer time | Not measured | Middle 498 ms, slowest 953 ms | Middle 18 ms, slowest 134 ms |

**What the two misses were.** One was our scoring script: the answer said "nine", the script looked for "9". The other was a real mistake that our checks let through:

> Asked: How many runs came in over 1?
> The fact: Over 1 of innings 1 gave **7** runs and 0 wickets.
> The AI said: The first over of the match yielded just **1** run.

The number check passed it because a 1 is in the fact, as the over's own number. The check now also asks *what* each number counts: "1 run" must be in the facts as runs. This line is now a test.

**What the AI adds.** For questions our rules understand, code alone is as accurate and much faster. The AI is there for friendlier wording and for questions phrased in ways our rules don't expect. That is why every AI answer is checked, and why the site keeps working without it.

**Cost.** An Ask request is about 900 tokens in and 100 to 200 out, estimated from the length of the text. The site uses Groq's free plan, so it costs nothing and is limited per day instead. At the paid price other sites list for this model ($0.80 and $4.00 per million tokens), it would be about $0.0015 a question.

## Lines the checks refuse

Each of these is a test in `tests/unit/ai.test.ts` or `tests/unit/broken-ai.test.ts`.

| What the AI wrote | Why it is refused |
|---|---|
| He has 46 runs (he has 45) | A number that is not in the facts |
| Over 1 yielded just 1 run | A right number for the wrong thing |
| Vivaan Nairo hits a FOUR to point off Lachie Boydon | Batter and bowler swapped |
| Lachie Boydon is out stumped by Vivaan Nairo | Credits the wrong player |
| The top scorer is Virat Kohli | A name from outside the match |

When the AI replies with a web page, nothing, half a sentence, the wrong types, facts that don't exist or an error, fans get the answer from the scorebook. When it is slow, Ask stops waiting after 3.5 seconds if our rules already have the answer.

## Does the chat filter work?

There are two layers: word rules, then an AI that reads for meaning. If the AI can't answer, a small model of our own takes its place. A result on phrases you tuned for proves little, so here is what happened on ones the rules had never seen, in English, Hindi and Hinglish.

| Test | Insults blocked | Normal cricket talk wrongly blocked |
|---|---|---|
| Rules and AI, earlier test of 60 messages, 40 of them hard | 28 of 28 | 0 of 32 |
| Rules alone, first try on 30 insults without swear words | 6 of 30 | 0 of 30 |
| Rules alone, after adding rules, on another 30 | 1 of 30 | 1 of 30 |
| **Rules and our own model, AI off**, on those 30 and 30 newer ones ([the list](../tests/unseen-chat.json)) | **39 of 60** | **1 of 60** |

More rules did not help with insults in fresh words, so we trained a small model instead. It learnt from about 13,000 public messages in English, Hindi and Hinglish, plus our own cricket phrases. It is 87 KB, runs inside our server, and can't be down or run out. On messages from the same dataset that it had not seen, it blocks 78% of the abusive English ones, 83% of the Hindi and 52% of the Hinglish.

After seeing the second row we fixed its one wrong block and added a few of its worst threats to the rules. That raised the rules alone to 6 of those 30, so the first 30 of the 60 are not fully fresh. On the newer 30, which nothing was changed for, the result is 21 of 30.

So with the AI off, about one new insult in three still gets through, and Hinglish is the weakest. Then reporting is what is left: a message disappears for the person who reports it at once, and for everyone after three reports.

`npm run eval:ai` runs every layer on the same list with your own AI key.

## Is the scoring right on real cricket?

`scripts/real-finals.ts` adds up real T20 internationals from [Cricsheet](https://cricsheet.org), using only the balls, and compares who won and by how much with the official result.

**5,574 of 5,581 matches agree** (1,284,529 balls). Of the seven that don't, five are out by one run or by a couple of wickets, and two come out as a tie. We have not found out why. Rain-shortened matches and ties are left out, because adding up can't settle them. This checks the scorer of the [Real finals](https://13-200-76-138.sslip.io/finals) page. The live match has its own scorer, checked against 3,000 simulated matches.

## Other checks

| Check | Where | Result |
|---|---|---|
| The brief's contract, a WebSocket held open, cut and resumed (`npm run test:live`) | Live, 25 Dec 2026, `f370fe6` | All passed |
| Accessibility, 30 screens in both themes (`tests/a11y.cjs`) | Live and local | 0 problems |
| Phones 320, 375 and 390 px wide (`tests/phone.cjs`) | Local, and live (`f370fe6`) | 64 of 64, and 57 of 57. The live run leaves out a match change, which needs the private admin login |
| Lost signal, expired login, wrong clock in a real browser (`tests/browser.cjs`) | Local | 27 of 27 |
| Unit and contract tests | Local, and GitHub on every push | 225 and 49 passed |

Not checked: real iPhones and Android phones for alerts, radio and voice, and more than 400 fans on the live server.
