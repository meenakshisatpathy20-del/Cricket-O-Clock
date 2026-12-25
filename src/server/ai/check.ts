// The lie detector: AI text is published only if every number and name in it comes from the facts it was given.
import { TEAMS } from '../../shared/teams.ts';
import type { BallFacts } from '../../shared/types.ts';
import { ZONE_NAMES } from '../../engine/simulator.ts';

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, century: 100 };

export function numbersIn(text: string): string[] {
  const digits = text.match(/\d+(?:\.\d+)?/g) ?? [];
  const words: string[] = [];
  const re = new RegExp(`\\b(?:(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ])?(${WORDS.join('|')}|${Object.keys(TENS).join('|')})s?\\b`, 'gi');
  for (const m of text.matchAll(re)) {
    const w = m[2].toLowerCase();
    // "one" is usually not a number ("that one", "one to remember").
    if (w === 'one' && !m[1]) continue;
    words.push(String((m[1] ? TENS[m[1].toLowerCase()] : 0) + (TENS[w] ?? WORDS.indexOf(w))));
  }
  return [...digits.map((d) => String(Number(d))), ...words];
}

const NAMES = Object.values(TEAMS).flatMap((t) => t.squad.flatMap((n) => [n, ...n.split(' ')]).concat(t.name));
const has = (text: string, word: string, flags = 'iu') => new RegExp(`(?<![\\p{L}])${word}(?![\\p{L}])`, flags).test(text);

/** Returns the first problem found, or null if every number and known name is in the facts. */
export function findInvention(text: string, facts: string): string | null {
  const allowed = new Set(numbersIn(facts));
  const number = numbersIn(text).find((n) => !allowed.has(n));
  if (number !== undefined) return `number ${number}`;
  // Capitals matter here: "Will" is a player, "will" is a word.
  const name = NAMES.find((n) => n.length > 3 && has(text, n, 'u') && !has(facts, n));
  if (name) return `name ${name}`;
  // A capitalised word in mid-sentence that the facts don't contain is probably a real player or place.
  const stranger = [...text.matchAll(/(?<=[\p{Ll}\d,'’] )\p{Lu}\p{Ll}{2,}/gu)].find((m) => !has(facts, m[0]));
  return stranger ? `unknown name ${stranger[0]}` : null;
}
const COUNTED = '(runs?|wickets?|balls?|deliver(?:y|ies)|dots?|fours?|sixe?s?|extras?|overs?)';
const PAIR = new RegExp(`(?<![\\d./])(\\d+(?:\\.\\d+)?) (?:(?!off|and|for|in|from)[a-z-]+ )?${COUNTED}(?![a-z])`, 'g');
/**
 * A right number used for the wrong thing. A real AI answered "the first over yielded just 1 run" from "Over 1 gave 7 runs":
 * the 1 was in the facts, but as the over's own number. So "1 run" must be in the facts as runs, or as a number with no label.
 */
export function misusedNumber(text: string, facts: string): string | null {
  const plain = (s: string) => s.toLowerCase().replace(new RegExp(`\\b(${WORDS.join('|')})(?= (?:[a-z-]+ )?${COUNTED}(?![a-z]))`, 'g'), (w) => String(WORDS.indexOf(w)));
  const what = (unit: string) => (/^(d|b)/.test(unit) ? 'ball' : unit.startsWith('six') ? 'six' : unit.replace(/s$/, ''));
  const pairs = (s: string) => [...s.matchAll(PAIR)].map((m) => `${Number(m[1])} ${what(m[2])}`);
  const said = plain(facts), known = new Set(pairs(said));
  const loose = new Set(numbersIn(said.replace(PAIR, ' ').replace(/\b(over|innings|wicket) \d+|\(\d+ to \d+\)/g, ' ')));
  return pairs(plain(text)).find((p) => !known.has(p) && !loose.has(p.split(' ')[0])) ?? null;
}

/** Which words belong to which way of getting out. */
const DISMISSALS: [RegExp, string][] = [[/\bbowled\b/i, 'bowled'], [/\b(caught|catch)\b/i, 'caught'], [/\bstumped\b/i, 'stumped'], [/\b(lbw|leg before)\b/i, 'lbw'], [/\brun out\b/i, 'run out']];

const SCORES = '(?:hits?|smash(?:es)?|smacks?|scores?|nudges?|push(?:es)?|works?|finds?|clears?|launch(?:es)?|lofts?|lifts?|punch(?:es)?|whacks?|slams?|collects?|picks? up|blasts?|crunch(?:es)?|cracks?|guides?|steers?|places?|taps?|runs?|muscles?|thumps?|sends?\\b(?! down)|takes?\\b(?! (?:the|a|his|another) wicket))';
/** The right names in the wrong jobs: a real AI wrote "Nairo hits a four off Boydon" when Nairo was bowling. */
export function rolesMixed(text: string, b: BallFacts, mustName = true): string | null {
  const any = (name: string) => `(?:${name}|${name.split(' ').filter((p) => p.length > 2).join('|')})(?![\\p{L}])`;
  const says = (re: string) => new RegExp(`(?<![\\p{L}])${re}`, 'iu').test(text);
  if (mustName && (b.runs || b.isWicket) && !says(any(b.batter))) return 'misses the batter';
  // "Nairo hits the stumps" is fine when it is a wicket.
  if ((!b.isWicket && says(`${any(b.bowler)}(?: \\w+ly)? ${SCORES}`)) || says(`(?:off|against) ${any(b.batter)}`) || says(`${any(b.batter)}['’]s? (?:\\w+ )?(?:delivery|ball|over|bowling|spell)`)) return 'swaps batter and bowler';
  // Our data doesn't say who took a catch, broke the stumps or threw the ball.
  if (b.isWicket && b.wicketType !== 'bowled' && b.wicketType !== 'lbw' && says(`(?:caught|catch|stumped|run out)[^.!]* by ${any(b.bowler)}`)) return 'credits the wrong player';
  return null;
}

/**
 * Look-alike characters would hide a wrong place or number from the check, so the text is made plain first: full-width
 * and other digits, invisible characters, special spaces, and every hyphen or dash inside a word. Then "long on" and "mid-wicket" become our names.
 */
export const plainHyphens = (text: string) => text.normalize('NFKC').replace(/[\p{Cf}\u034f]/gu, '').replace(/\s+/g, ' ')
  .replace(/\p{Nd}/gu, (d) => { let zero = d.codePointAt(0)!; while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && d.codePointAt(0)! - zero < 9) zero--; return String(d.codePointAt(0)! - zero); })
  .replace(/[\u2010\u2011]|(?<=\p{L})[\u2012\u2013\u2212](?=\p{L})/gu, '-').replace(/\blong (on|off)\b(?! \w+ing)/gi, 'long-$1').replace(/\bmid[- ]wicket\b/gi, 'midwicket');
/** Commentary has stricter rules: it must also describe the right event, in the right place. */
export function checkCommentary(text: string, b: BallFacts, facts: string, mustName = true): string | null {
  text = plainHyphens(text);
  if (text.length < 8 || text.length > 200) return 'length';
  const invented = findInvention(text, facts);
  if (invented) return invented;
  const says = (re: RegExp) => re.test(text);
  if (says(/result:|score now|\bseq\b/i)) return 'copies our labels';
  // "Stumped for five" sounds like the batter's score, but five may be the wickets. "45 for 5" is fine.
  const alone = text.match(new RegExp(`(?<!\\d )\\bfor (\\d+|${WORDS.filter((w) => w !== 'one').join('|')})\\b`, 'i'));
  if (!b.freeHit && says(/\bfree[- ]hit\b/i) && b.extraType !== 'noball') return 'claims a free hit';
  if (alone && numbersIn(alone[1])[0] !== String(b.runs)) return 'unclear score';
  if (!b.isWicket && says(/\bout!|\b(is out|has to go|wicket falls|takes the wicket|bowled him|caught|stumped|lbw|run out|dismissed|departs)\b/i)) return 'claims a wicket';
  if (b.isWicket && !says(/\b(out|gone|wicket|bowled|caught|catch|stumped|stumps|lbw|run out|dismissed|departs|falls)\b/i)) return 'misses the wicket';
  if (DISMISSALS.some(([word, type]) => says(word) && b.wicketType !== type)) return 'wrong dismissal';
  if (b.runs !== 6 && says(/\b(six|sixer|maximum)\b/i)) return 'claims a six';
  if (b.runs !== 4 && says(b.extras === 4 ? /\bfours?\b(?! (?:leg )?byes)/i : /\bfours?\b/i)) return 'claims a four';
  if (b.runs !== 4 && b.runs !== 6 && says(/\b(boundary|over the rope|to the fence)\b/i)) return 'claims a boundary';
  // Real lines from a trial: a single "crossing the ropes", and a four that "clears" them.
  if (b.runs < 4 && b.extras < 4 && says(/\bropes?\b|\bfence\b/i)) return 'claims a boundary';
  if (b.runs !== 6 && says(/\b(over|clear(?:s|ing)?|beyond) the (ropes?|boundary|fence|crowd)|\b(in)?to the (crowd|stands)\b/i)) return 'claims a six';
  if (b.zone && says(/\bleaves? (it|the ball|that)\b/i)) return 'invents a delivery or shot';
  if (says(/\b(mid-?(on|off)|slips?|gully|silly point|extra cover|deep cover|long leg|cow corner)\b/i)) return 'wrong place';
  if (b.extraType !== 'wide' && says(/\bwide (ball|called|from|down)\b/i)) return 'claims a wide';
  if (b.extraType !== 'noball' && says(/\bno[- ]ball\b/i)) return 'claims a no-ball';
  if (!b.isWicket && b.runs < 4 && says(/\bgone\b/i)) return 'claims a wicket';
  // Match history is not in one ball's data either.
  if (says(/\b(hat[- ]?trick|maiden|partnership|captain|debut|record|career|in a row|consecutive|back[- ]to[- ]back|again|another|personal best|off the mark|wicket-?keeper|first (runs?|ball)|new batter|last over|final over)\b/i)) return 'invents history';
  // Pace, delivery and shot are not in our data, so the AI may not make them up.
  if (says(/\b(yorker|bouncer|googly|full toss|short ball|good length|slower ball|edge[sd]?|edging|cuts?|cutting|pull(?:s|ed)|hook(?:s|ed)|dr(?:ives?|ove)|sweeps?|swept|flick(?:s|ed)?|glance[sd]?|inswinger|outswinger|leg[- ]?break|off[- ]?break|doosra|reverse sweep|scoop|cover drive|straight drive|pull shot|hook shot|km\/?h|kph|mph)\b/i)) return 'invents a delivery or shot';
  const mixed = rolesMixed(text, b, mustName);
  if (mixed) return mixed;
  // It must say what happened, not only avoid saying what didn't.
  if (!b.isWicket) {
    if (b.extraType === 'wide' && !says(/\bwides?\b/i)) return 'misses the wide';
    if (b.extraType === 'noball' && !says(/\bno[- ]ball\b/i)) return 'misses the no-ball';
    if (b.runs === 6 && !b.extraType && !says(/\b(six|sixer|maximum)\b/i)) return 'misses the six';
    if (b.runs === 4 && !b.extraType && !says(/\b(four|boundary)\b/i)) return 'misses the four';
    // "Dastoor bowls Boydon" means out, to a cricket fan.
    if (says(new RegExp(`\\bbowls (him|${b.batter.split(' ').join('|')})\\b`, 'i'))) return 'claims a wicket';
  }
  const zone = ZONE_NAMES.find((z) => z !== b.zone && z !== 'point' && z !== 'third' && has(text, z));
  return zone ? `wrong place ${zone}` : null;
}
