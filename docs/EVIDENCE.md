# Evidence

Real output, with the date, the place and the settings. **Live** means the public site on one AWS server in Mumbai, over the internet. **Local** means one development machine with 4 processors, so there is no internet delay in those numbers. Don't read a local number as a live one.

Every match here is simulated. Run any command yourself; nothing needs a password except where it says so.

## Does a fan ever miss a ball?

| | Live | Local |
|---|---|---|
| When | 25 Dec 2026 | 25 Dec 2026, 18:23 UTC |
| Code | `978c724` | The commit that added this page |
| Command | `BASE_URL=https://13-200-76-138.sslip.io FANS=50 npm run test:load` | `BASE_URL=http://localhost:3900 FANS=300 npm run test:load` |
| Length | 30 seconds | 30 seconds |
| Fans | 50, of whom 10 cut off and returned | 300, of whom 60 cut off and returned |
| Balls delivered | 750 | 3,600 |
| Missed, repeated or out of order | **0** | **0** |
| Half within | 11 ms | 9 ms |
| 95% within | 18 ms | 14 ms |
| 99% within | Not measured on this run | 17 ms |
| Slowest | 22 ms | 18 ms |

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

| | Live, AI on (`978c724`) | Local, AI off |
|---|---|---|
| Right | 15 of 17 | 17 of 17 |
| Answer time | Not measured on this run | Middle 18 ms, slowest 134 ms |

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

There are two layers: word rules, then an AI that reads for meaning. A result on phrases you tuned for proves little, so here is what happened on ones the rules had never seen, in English, Hindi and Hinglish.

| Test | Insults blocked | Normal cricket talk wrongly blocked |
|---|---|---|
| Rules and AI, earlier test of 60 messages, 40 of them hard | 28 of 28 | 0 of 32 |
| Rules **alone**, first try on 30 insults without swear words | 6 of 30 | 0 of 30 |
| Rules **alone**, after adding rules, on another 30 ([the list](../tests/unseen-chat.json)) | **1 of 30** | 1 of 30 |

So the word rules are good at swearing, slurs, threats and disguised spellings, and poor at an insult in fresh words, even after more rules. The AI does that part. If the AI is down, more gets through, and reporting is what is left: a message disappears for the person who reports it at once, and for everyone after three reports.

We fixed the one wrong block and added the worst threats from that list, so it is no longer unseen. `npm run eval:ai` runs both layers on it with your own AI key.

## Other checks

| Check | Where | Result |
|---|---|---|
| The brief's contract, a WebSocket held open, cut and resumed (`npm run test:live`) | Live, 25 Dec 2026, `978c724` | All passed |
| Accessibility, 28 screens in both themes (`tests/a11y.cjs`) | Live and local | 0 problems |
| Phones 320, 375 and 390 px wide (`tests/phone.cjs`) | Local | 64 of 64 |
| Lost signal, expired login, wrong clock in a real browser (`tests/browser.cjs`) | Local | 27 of 27 |
| Unit and contract tests | Local, and GitHub on every push | 221 and 49 passed |

Not checked: real iPhones and Android phones for alerts, radio and voice, and more than 50 fans on the live server.
