import type { Ball } from '../shared/types.ts';

/** The short mark for a ball on the strip and in the feed. */
export const mark = (b: Ball) => (b.isWicket ? 'W' : b.extraType === 'wide' ? 'wd' : b.extraType === 'noball' ? (b.runs ? `nb${b.runs}` : 'nb') : b.extraType === 'bye' ? `b${b.extras}` : b.extraType === 'legbye' ? `lb${b.extras}` : b.runs === 0 ? '•' : String(b.runs));
export const kind = (b: Ball) => (b.isWicket ? 'wicket' : b.runs === 6 ? 'six' : b.runs === 4 ? 'four' : b.extraType ? 'extra' : '');
/** "4.3": the third ball of the fifth over. */
export const ballName = (b: Ball) => `${b.over - 1}.${b.ballInOver}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
