// A very small model of our own that judges chat when the AI service can't. It runs inside our server, so it can't be down or run out.
// It counts words and pieces of words, and each piece has a learnt weight: a sum above the line means "looks like abuse".
// Learnt by scripts/train-chat.ts from open data. It is a spare, not a replacement: it knows words, not meaning.
import { readFileSync } from 'node:fs';

export const SLOTS = 1 << 16;
/** Turns any text piece into a slot number, always the same one. */
function slot(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h ^ (h >>> 15)) & (SLOTS - 1);
}
export function pieces(text: string): number[] {
  const words = text.normalize('NFKC').toLowerCase().replace(/https?:\S+|\burl\b|@\w+/g, ' ').match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0, 80) ?? [], found = new Set<number>();
  words.forEach((w, i) => {
    found.add(slot(`w:${w}`));
    if (i) found.add(slot(`p:${words[i - 1]} ${w}`));
    const padded = ` ${w} `;
    for (let n = 3; n <= 5; n++) for (let k = 0; k + n <= padded.length; k++) found.add(slot(`c:${padded.slice(k, k + n)}`));
  });
  return [...found];
}
interface Model { step: number; bias: number; line: number; weights: string }
const model = JSON.parse(readFileSync(new URL('./chat-model.json', import.meta.url), 'utf8')) as Model;
const weights = new Int8Array(Buffer.from(model.weights, 'base64'));

export function looksAbusive(text: string, line = model.line): boolean {
  const p = pieces(text);
  if (!p.length) return false;
  return model.bias + (p.reduce((a, i) => a + weights[i], 0) * model.step) / Math.sqrt(p.length) > line;
}
