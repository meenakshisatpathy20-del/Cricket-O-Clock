// A fan's own shirt: a country's colours and a number, stored as text like "IND-18".
import { TEAMS } from './teams.ts';
export function parseShirt(s: string | null | undefined): { team: string; number: number } | null {
  const m = /^([A-Z]{3})-(\d{1,2})$/.exec(s ?? '');
  return m && Object.hasOwn(TEAMS, m[1]) ? { team: m[1], number: Number(m[2]) } : null;
}
