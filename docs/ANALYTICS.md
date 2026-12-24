# Analytics events

Google Analytics 4 loads only if `NEXT_PUBLIC_GA_ID` is set when building **and** the visitor taps Allow. Until then nothing is loaded or sent. No name, email, question or message is ever included.

| Event | When | Extra data |
|---|---|---|
| `nav_click` | A tab or footer link is tapped | `label` |
| `scroll_depth` | A page is read to 25, 50, 75 or 100% | `percent` |
| `filter_commentary` | A commentary filter is chosen | `filter` |
| `copy_link` | An invitation is copied | |
| `tour` | One of the three quick-tour buttons is pressed | `step` |
| `invite` | Invite friends is tapped | |
| `signup` | Someone joins or logs in | |
| `predict` | A prediction is saved | |
| `player_vote` | A player of the match vote is saved | |
| `chat` | A message is sent | |
| `ask` | A question is asked | |
| `take_seat` | A virtual seat is taken | |
| `play_ball` | Play this ball is used | |
| `tv_sync`, `radio` | Match my TV or Radio is used | |
| `proof_test` | The 50-fan test is run | |

The code is in `src/components/Analytics.tsx`. To check it without a Google account, run `node tests/browser.cjs`, which listens for the events.
