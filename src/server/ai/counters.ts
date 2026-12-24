// Running totals shown on the Proof page, kept in the database so a restart does not reset them.
import { like, sql } from 'drizzle-orm';
import { db, schema as t } from '../db/index.ts';

export type Counter = 'commentary_ai' | 'commentary_rejected' | 'commentary_failed' | 'ask_answered' | 'ask_refused' | 'ask_corrected' | 'chat_allowed' | 'chat_blocked';
export function count(name: Counter, by = 1) {
  void db.insert(t.settings).values({ key: `count:${name}`, value: String(by) })
    .onConflictDoUpdate({ target: t.settings.key, set: { value: sql`(${t.settings.value}::bigint + ${by})::text` } })
    .catch((err) => console.error('Counter not saved:', err.message));
}
export async function counters(): Promise<Partial<Record<Counter, number>>> {
  const rows = await db.select().from(t.settings).where(like(t.settings.key, 'count:%'));
  return Object.fromEntries(rows.map((r) => [r.key.slice(6), Number(r.value)]));
}
