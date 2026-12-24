// Running totals shown on the Proof page, kept in the database so a restart does not reset them.
import { like, sql } from 'drizzle-orm';
import { db, schema as t } from '../db/index.ts';

export type Counter = 'commentary_ai' | 'commentary_reused' | 'commentary_rejected' | 'commentary_failed' | 'ask_answered' | 'ask_refused' | 'ask_corrected' | 'chat_allowed' | 'chat_blocked' | 'chat_hidden' | 'crash' | 'sync_ok' | 'sync_slow' | 'sync_rebuilt';
let waiting = new Map<Counter, number>();
export function count(name: Counter, by = 1) {
  waiting.set(name, (waiting.get(name) ?? 0) + by);
}
/** Written once a second, so thousands of fans returning together are one database write, not thousands. */
export async function saveCounters() {
  const batch = waiting;
  waiting = new Map();
  for (const [name, by] of batch) {
    try {
      await db.insert(t.settings).values({ key: `count:${name}`, value: String(by) })
        .onConflictDoUpdate({ target: t.settings.key, set: { value: sql`(${t.settings.value}::bigint + ${by})::text` } });
    } catch (err) { count(name, by); console.error('Counter not saved:', (err as Error).message); }
  }
}
setInterval(() => void saveCounters(), 1000).unref();
export async function counters(): Promise<Partial<Record<Counter, number>>> {
  const rows = await db.select().from(t.settings).where(like(t.settings.key, 'count:%'));
  return Object.fromEntries(rows.map((r) => [r.key.slice(6), Number(r.value)]));
}
