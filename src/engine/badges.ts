// Badges and levels, worked out from a fan's settled predictions every time. Nothing extra is stored,
// so a badge can never disagree with the points. Every count here only goes up, so a badge is never taken away.
export interface FanStats { points: number; played: number; exact: number; bestStreak: number; bigOvers: number; chase: number; playerVotes: number }
export interface Badge { id: string; name: string; how: string; have: number; need: number }

const BADGES: [id: string, name: string, how: string, need: number, get: (s: FanStats) => number][] = [
  ['debut', 'Debut', 'Have your first prediction scored', 1, (s) => s.played],
  ['spot-on', 'Spot on', 'Get one over exactly right', 1, (s) => s.exact],
  ['selector', 'Selector', 'Vote for a player of the match', 1, (s) => s.playerVotes],
  ['big-over', 'Big-over hunter', 'Call an over of 11 or more', 1, (s) => s.bigOvers],
  ['chaser', 'Cool in the chase', 'Get 3 overs right in second innings', 3, (s) => s.chase],
  ['hat-trick', 'Hat-trick', 'Get 3 overs right in a row', 3, (s) => s.bestStreak],
  ['century', 'Century', 'Score 100 points', 100, (s) => s.points],
  ['regular', 'Regular', 'Have 25 predictions scored', 25, (s) => s.played],
];
export const badgesFor = (s: FanStats): Badge[] => BADGES.map(([id, name, how, need, get]) => ({ id, name, how, need, have: Math.min(need, get(s)) }));

export const LEVELS: [from: number, name: string][] = [[0, 'Gully cricketer'], [50, 'Club player'], [150, 'State player'], [400, 'International'], [1000, 'Legend']];
export function levelFor(points: number) {
  const i = LEVELS.findLastIndex(([from]) => points >= from), next = LEVELS[i + 1];
  return { number: i + 1, name: LEVELS[i][1], from: LEVELS[i][0], next: next ? { name: next[1], at: next[0] } : null };
}
