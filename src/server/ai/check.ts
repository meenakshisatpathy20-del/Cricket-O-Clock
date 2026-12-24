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
const has = (text: string, word: string) => new RegExp(`(?<![\\p{L}])${word}(?![\\p{L}])`, 'iu').test(text);

/** Returns the first problem found, or null if every number and known name is in the facts. */
export function findInvention(text: string, facts: string): string | null {
  const allowed = new Set(numbersIn(facts));
  const number = numbersIn(text).find((n) => !allowed.has(n));
  if (number !== undefined) return `number ${number}`;
  const name = NAMES.find((n) => n.length > 3 && has(text, n) && !has(facts, n));
  return name ? `name ${name}` : null;
}

/** Commentary has stricter rules: it must also describe the right event, in the right place. */
export function checkCommentary(text: string, b: BallFacts, facts: string): string | null {
  if (text.length < 8 || text.length > 200) return 'length';
  const invented = findInvention(text, facts);
  if (invented) return invented;
  const says = (re: RegExp) => re.test(text);
  if (!b.isWicket && says(/\b(out!|is out|gone!|wicket|bowled him|caught|stumped|lbw|run out|dismissed|departs)\b/i)) return 'claims a wicket';
  if (b.isWicket && !says(/\b(out|gone|wicket|bowled|caught|catch|stumped|stumps|lbw|run out|dismissed|departs|falls)\b/i)) return 'misses the wicket';
  if (b.runs !== 6 && says(/\b(six|sixer|maximum)\b/i)) return 'claims a six';
  if (b.runs !== 4 && says(/\bfours?\b/i)) return 'claims a four';
  if (b.runs !== 4 && b.runs !== 6 && says(/\b(boundary|over the rope|to the fence)\b/i)) return 'claims a boundary';
  if (b.extraType !== 'wide' && says(/\bwide (ball|called|from|down)\b/i)) return 'claims a wide';
  if (b.extraType !== 'noball' && says(/\bno[- ]ball\b/i)) return 'claims a no-ball';
  // Pace, delivery and shot are not in our data, so the AI may not make them up.
  if (says(/\b(yorker|bouncer|googly|full toss|slower ball|inswinger|outswinger|leg[- ]?break|off[- ]?break|doosra|reverse sweep|scoop|cover drive|straight drive|pull shot|hook shot|km\/?h|kph|mph)\b/i)) return 'invents a delivery or shot';
  const zone = ZONE_NAMES.find((z) => z !== b.zone && z !== 'point' && z !== 'third' && has(text, z));
  return zone ? `wrong place ${zone}` : null;
}
