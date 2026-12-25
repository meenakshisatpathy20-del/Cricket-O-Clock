// Teaches the small chat model in src/server/ai/local-model.ts. Only needed to change it: the result is saved in the repo.
//   npx tsx scripts/train-chat.ts <folder>
// The folder holds en.json, hi.json and hin.json: the three languages of the open dataset textdetox/multilingual_toxicity_dataset
// on Hugging Face (licence: openrail++), as lists of {text, toxic}. The dataset itself is not in this repo.
import { readFileSync, writeFileSync } from 'node:fs';
const OUT = new URL('../src/server/ai/chat-model.json', import.meta.url);
try { readFileSync(OUT); } catch { writeFileSync(OUT, '{"step":1,"bias":0,"line":0,"weights":""}'); }
const { pieces, SLOTS } = await import('../src/server/ai/local-model.ts');
const { ABUSE, FINE } = await import('../src/server/ai/moderation-examples.ts');
const cricket = JSON.parse(readFileSync(new URL('./cricket-chat.json', import.meta.url), 'utf8')) as { abuse: string[]; fine: string[] };

interface Row { x: number[]; bad: number; weight: number; from: string }
const row = (text: string, bad: number, weight: number, from: string): Row => ({ x: pieces(text), bad, weight, from });
let seed = 7; const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const learn: Row[] = [], hidden: Row[] = [];
for (const lang of ['en', 'hi', 'hin']) {
  const rows = shuffle((JSON.parse(readFileSync(`${process.argv[2]}/${lang}.json`, 'utf8')) as { text: string; toxic: number }[]).map((r) => row(r.text, r.toxic, 1, lang))).filter((r) => r.x.length);
  // One in ten is hidden from the model and used to mark it.
  const cut = Math.floor(rows.length / 10);
  hidden.push(...rows.slice(0, cut)); learn.push(...rows.slice(cut));
}
// Cricket sounds violent ("murdered that ball"), so our own cricket examples count for more.
for (const t of [...ABUSE, ...cricket.abuse]) learn.push(row(t, 1, 3, 'ours'));
for (const t of [...FINE, ...cricket.fine]) learn.push(row(t, 0, 6, 'ours'));

const w = new Float64Array(SLOTS), g = new Float64Array(SLOTS).fill(1e-6); let bias = 0;
const sum = (x: number[]) => { let a = 0; for (const i of x) a += w[i]; return bias + a / Math.sqrt(x.length); };
for (let round = 0; round < 12; round++) for (const r of shuffle(learn)) {
  const p = 1 / (1 + Math.exp(-sum(r.x))), e = (p - r.bad) * r.weight, k = 1 / Math.sqrt(r.x.length);
  bias -= 0.02 * e;
  for (const i of r.x) { const d = e * k + 2e-5 * w[i]; g[i] += d * d; w[i] -= (0.12 * d) / Math.sqrt(g[i]); }
}
const step = Math.max(...w.map(Math.abs)) / 127, small = Int8Array.from(w, (v) => Math.round(v / step));
const score = (r: Row) => bias + (r.x.reduce((a, i) => a + small[i], 0) * step) / Math.sqrt(r.x.length);
// The line is set so that about 1 in 20 harmless hidden messages is blocked by mistake. Those are mostly angry politics; cricket talk does better.
const fine = hidden.filter((r) => !r.bad && r.from !== 'hi').map(score).sort((a, b) => a - b), line = Math.max(0, fine[Math.floor(fine.length * 0.95)]);
for (const from of ['en', 'hin', 'hi']) {
  const h = hidden.filter((r) => r.from === from), bad = h.filter((r) => r.bad), ok = h.filter((r) => !r.bad);
  console.log(`${from}: abusive blocked ${bad.filter((r) => score(r) > line).length} of ${bad.length}, harmless blocked by mistake ${ok.filter((r) => score(r) > line).length} of ${ok.length}`);
}
const round = (n: number) => Number(n.toPrecision(6));
writeFileSync(OUT, JSON.stringify({ step: round(step), bias: round(bias), line: round(line), weights: Buffer.from(small.buffer).toString('base64') }));
console.log(`Saved. Line ${round(line)}`);
