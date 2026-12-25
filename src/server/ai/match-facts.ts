// Answers a question from the facts by rules alone. No AI, no server: the browser uses this too, when there is no internet.
import { TEAMS } from '../../shared/teams.ts';
import type { MatchState } from '../../shared/types.ts';
import type { Fact } from './facts.ts';

export const REFUSAL = "I can't answer that from this match's data. Try asking about the score, batters, bowlers, overs or the chase.";

const KNOWN = new Set(Object.values(TEAMS).flatMap((t) => [t.name, t.code, ...t.name.split(' '), ...t.squad.flatMap((n) => n.split(' '))]).map((w) => w.toLowerCase()));

// Things people ask that a scorebook never records. Checked first, so a nearby word can't lead to a wrong answer.
export const UNKNOWABLE = /\b(1[89]|20)\d\d\b|world cup|\bipl\b|\btoss\b|captain|coach|umpire|breakfast|weather|rain|crowd|ticket|\bodi\b|test match|yesterday|tomorrow|career|history|\bfast(er|est)?\b|speed|km\/?h|\bmph\b|colou?r|\bage\b|how old|salary|married|wife|husband|yorkers?|bouncers?|catch(es)? (dropped|taken)|man of the match|player of the match|\bwhy\b/;

// Names that are also everyday words count as a name only with a capital inside the sentence, so "Who will win?" isn't about a player called Will.
const PLAIN_WORDS = new Set(['will', 'max', 'drew', 'butter']);
// Hindi questions in Hindi letters, so they work without the AI too.
const HINDI: [RegExp, string][] = [[/सबसे (ज़्यादा|ज्यादा|अधिक) रन|टॉप स्कोरर/g, ' top scorer '], [/सबसे (ज़्यादा|ज्यादा|अधिक) विकेट/g, ' most wickets '], [/स्कोर|कितने रन बने/g, ' score '], [/कौन जीत/g, ' who is winning '], [/कितने रन चाहिए|लक्ष्य/g, ' target '], [/आखिरी ओवर|पिछला ओवर|पिछले ओवर/g, ' last over '], [/रन रेट/g, ' run rate '], [/कौन (बल्लेबाज़ी|बल्लेबाजी|खेल)/g, ' who is batting '], [/कौन (गेंदबाज़ी|गेंदबाजी)/g, ' who is bowling ']];

/** Works without any AI: picks facts by keyword, and refuses anything it does not clearly recognise. */
export function matchFacts(question: string, m: MatchState, facts: Fact[]): Fact[] {
  const q = HINDI.reduce((text, [re, english]) => text.replace(re, english), question.toLowerCase().replace(/[’]/g, "'"));
  const get = (...ids: string[]) => facts.filter((f) => ids.includes(f.id));
  if (UNKNOWABLE.test(q)) return [];
  // A capitalised word in mid-sentence that we don't know is probably a real person or place.
  const strangers = [...question.matchAll(/(?<=[\p{Ll}\d,'’] )\p{Lu}\p{Ll}{2,}/gu)].map((x) => x[0].toLowerCase()).filter((w) => !KNOWN.has(w) && !/^(who|what|how|when|which|over|innings|run|rate|match|wicket|score|team)/.test(w));
  if (strangers.length) return [];
  const says = (re: RegExp) => re.test(q);
  if (says(/(last|previous|earlier) match|match before/)) return get('past1');

  const player = Object.values(TEAMS).flatMap((t) => t.squad).find((n) => n.split(' ').some((p) => p.length > 2 && (PLAIN_WORDS.has(p.toLowerCase()) ? (new RegExp(`(?<=\\S )${p}\\b`).test(question) || new RegExp(`\\b(did|does|has|is|was|by) ${p.toLowerCase()}\\b`).test(q)) : new RegExp(`\\b${p.toLowerCase()}\\b`).test(q))));
  if (player) {
    const mine = facts.filter((f) => /_(bat|bowl)\d+$/.test(f.id) && f.text.startsWith(player));
    const chosen = mine.filter((f) => f.id.includes(says(/bowl|wicket|econom|figures/) ? '_bowl' : '_bat'));
    return chosen.length ? chosen : mine;
  }
  // Naming a team means that team's innings. A team that isn't playing, or hasn't batted yet, has no answer.
  const team = Object.values(TEAMS).find((t) => new RegExp(`\\b(${t.name.toLowerCase()}|${t.code.toLowerCase()})\\b`).test(q));
  const playing = [m.inns[0].team, m.inns[0].bowlingTeam];
  if (team && !playing.includes(team.code)) return [];
  const named = team ? m.inns.findIndex((i) => i.team === team.code) + 1 : 0;
  const no = named || (says(/first innings|1st innings/) ? 1 : says(/second innings|2nd innings|\bchase\b/) ? (m.innings === 2 ? 2 : 0) : m.innings);
  const inn = `inn${no}`;

  const overNo = q.match(/\bover (?:number )?(\d+)|(\d+)(?:st|nd|rd|th) over/);
  if (overNo) return get(`${inn}_over${overNo[1] ?? overNo[2]}`);
  if (says(/\bsquads?\b|playing (11|xi|eleven)|line.?up|who.*\bteam\b.*\bplayers?\b/)) return get(...(team ? [team.code] : playing).map((c) => `squad_${c}`));
  // "Last 3 overs" means finished overs. If fewer have been bowled, the innings so far is the honest answer.
  const lastN = q.match(/\b(?:last|past|previous) (two|three|four|five|\d+) overs/);
  if (lastN) { const n = { two: 2, three: 3, four: 4, five: 5 }[lastN[1]] ?? Number(lastN[1]), f = get(`last_${n}_overs`); return n === 1 ? get('last_over') : f.length ? f : n <= 5 ? get(`inn${m.innings}_total`) : []; }
  const rules: [RegExp, string][] = [
    [/most (sixes|6s)|(sixes|6s).*\bmost\b/, 'most_sixes'], [/most (fours|4s)|(fours|4s).*\bmost\b/, 'most_fours'],
    [/econom/, 'best_economy'], [/\bducks?\b/, 'ducks'],
    [/best bowl|most wickets|top wicket|leading wicket|bowling figures|wicket.?taker/, 'best_bowler'],
    [/(biggest|best|most expensive|highest|worst|costliest) over/, `${inn}_best_over`],
    [/(biggest|best|highest|largest|longest) (partnership|stand)/, 'best_stand'], [/partnership|\bstand\b/, 'partnership'],
    [/top.?scor|highest scor|most runs|scored? (the )?most|best bat|leading (run|scor)|sabse (zyada|jyada)/, team ? `${inn}_top` : 'top_scorer'],
    [/last wicket|(got|get|gets|is|was) out|\bfell\b|dismiss|out last/, `${inn}_last_wicket`],
    [/last over|previous over/, 'last_over'], [/(last|latest|previous) (ball|delivery)\b/, 'last_ball'], [/last (six|6|few|ball|balls)|recent/, 'last_balls'],
    [/extras?|wides?|no.?balls?|\bbyes?\b/, `${inn}_extras`], [/\b(sixes|fours|boundaries|6s|4s)\b/, 'boundaries'], [/\bdots?\b/, 'dots'],
    [/who.*\b(bowling|bowler)\b|current bowler/, 'bowling_now'], [/on strike|at the crease|who.*\b(batting|batters?|batsm[ae]n)\b|kaun khel/, 'at_crease'],
    [/\bneed|target|\bchas|required|\brrr\b|(balls?|overs?|runs?) (are |is )?(left|remaining)|to win\b|kitne (run|ball)/, m.result ? 'result' : 'chase'],
    [/project(ed|ion)|(predicted|expected|final|likely) (score|total)|heading for/, m.result ? 'result' : 'projected'],
    [/who.*\b(win|wins|winning|won|ahead)\b|win (chance|probab)|\bresult\b|kaun jeet|\bjeet/, m.result ? 'result' : 'winner'],
    [/batted first|who('s| is| are)? playing|which teams|format|how many overs (in|is) (the|this) match/, 'format'],
    [/which team|run.?rate|\bcrr\b|\bscore\b|how many (runs|wickets|overs)|\btotal\b|what'?s happening|summary|summari[sz]e|catch me up/, team || no !== m.innings ? `${inn}_total` : 'score'],
  ];
  const id = rules.find(([re]) => re.test(q))?.[1];
  if (!id) return [];
  // A summary is a few facts together.
  if (/summar|catch me up|what'?s happening/.test(q)) return get('score', m.result ? 'result' : 'chase', 'top_scorer', 'best_bowler');
  return get(id);
}
