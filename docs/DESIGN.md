# Design notes

Who it is for: a cricket fan on a phone, often with poor signal, who wants the score first and a reason to stay second.

## Rules we kept

- **Score first.** The score and the latest ball are inside the top 300 pixels and stay there on every tab.
- **Colour has a job.** Green is always a four, amber a six, red a wicket. The two teams' flags colour the stripe and the win bar, and never change those meanings.
- **Doodles don't cover data.** The hand-drawn players live on their own canvas. A celebration never hides the score or delays a ball.
- **Say what happened.** Every action ends in words: saved, waiting, sent, refused and why.

## Colours

Each colour is named by its job in `src/app/globals.css`, so a new theme is one new block. The page is mown grass, the cards are cream like cricket whites, main buttons are leather red with a stitched seam, and the score hangs on number plates on a green scoreboard. The scoreboard, top bar and tab bar share one class, `.paint`, that swaps the same colour names for chalk on green. Light is the default and needs no JavaScript. We use a small set of named colours instead of ten shades of each, because unused shades are just extra download.

Contrast, where 4.5 is the WCAG AA minimum for text:

| Pair | Light | Dark | |
|---|---|---|---|
| Main text on the page | 12.4 | 17.7 | Pass |
| Main text on a card | 15.3 | 16.2 | Pass |
| Quiet text on the page | 6.6 | 8.9 | Pass |
| Quiet text on a card | 8.2 | 8.2 | Pass |
| Quiet text on a raised area | 6.8 | 7.1 | Pass |
| Green, for fours | 5.3 | 7.0 | Pass |
| Amber, for sixes | 5.7 | 8.3 | Pass |
| Error text | 7.3 | 9.3 | Pass |
| Scoreboard text | 11.1 | 15.5 | Pass |
| Quiet scoreboard text | 8.1 | 11.2 | Pass |
| Mark on a four | 8.0 | 8.0 | Pass |
| Mark on a six | 9.2 | 9.2 | Pass |
| Mark on a wicket | 7.6 | 7.6 | Pass |
| Mark on an extra | 7.9 | 11.0 | Pass |

`node tests/a11y.cjs` checks every screen in both themes.

## Screen sizes

| Width | Layout |
|---|---|
| 320 to 899 px | One column. The five tabs sit at the bottom, under the thumb. Pitch, Stadium and My seat take turns in one space |
| 900 px and up | Two columns. The pitch stays on screen beside the tab you are reading |

Every button is at least 44 pixels tall. Wide tables scroll inside their own box, with the player's name fixed on the left.

## How controls respond

| State | What happens |
|---|---|
| Hover | The border darkens, 150 ms |
| Pressed | Shrinks to 96%, 120 ms, so a tap is felt before the server answers |
| Loading | The label changes ("Saving…") and the button can't be pressed twice. Loading screens use grey shapes the size of the real content, so nothing jumps |
| Success | The choice stays filled in and a line of text confirms it |
| Error | A sentence in red beside the control says what to do next. No shaking |
| Disabled | Faded, with the reason nearby |

People who ask their phone for less motion get still pictures.

## A fan's journey

1. **Opens the link.** The live match is the home page: no landing page, no sign-up wall.
   *If it can't connect:* the last saved score is shown and marked as saved.
2. **Taps a run range for the next over.** Three big buttons.
   *Not joined yet:* the choice is kept, one tap plays as a guest, and it is saved. No email needed.
   *No signal:* the choice waits on the phone, and the fan is told later whether it counted.
   *Too late:* "That over has started", and the next over opens.
3. **The over ends.** A banner gives the points, and any new badge.
4. **Finds a reason to stay.** Take a seat, bring friends to the stand, vote for the player of the match, play the ball, ask a question.
   *Chat blocked or too fast:* the message stays in the box, with the reason or a countdown.
5. **Loses signal, then returns.** "You missed 5 balls: 9 runs, 1 wicket", then live again.
   *Login ran out:* the match carries on, the login box opens, and anything unsent is kept.

The three hardest moments, and what we did: joining (one-tap guest), not knowing whether a late prediction counted (a clear answer and a receipt), and coming back mid-match (the catch-up line).

## No landing page

A page of claims would push the live score out of sight, and we have no testimonials or user numbers to put on it. We won't invent any. `/proof` does that job instead: each claim has a button that tests it.
