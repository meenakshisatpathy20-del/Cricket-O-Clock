import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import * as schema from './schema.ts';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 12 });
// A dropped idle connection must not crash the server; the next query opens a new one.
pool.on('error', (err) => console.error('Database connection lost:', err.message));
export const db = drizzle(pool, { schema });

export async function setUpDatabase() {
  // Two servers may start together. The lock makes them run the migrations one after the other.
  // A database that is still waking up gets a minute to answer.
  const giveUp = Date.now() + 60_000;
  let client: pg.PoolClient | null = null;
  while (!client) {
    try { client = await pool.connect(); } catch (err) {
      if (Date.now() > giveUp) throw err;
      console.warn('Waiting for the database:', (err as Error).message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  try {
    await client.query('select pg_advisory_lock(7001)');
    await migrate(drizzle(client), { migrationsFolder: './drizzle' });
  } finally {
    await client.query('select pg_advisory_unlock(7001)').catch(() => {});
    client.release();
  }
}

/** Reads a setting, creating it once if it is missing. Safe when two servers ask at the same moment. */
export async function settingOr(key: string, make: () => string): Promise<string> {
  await db.insert(schema.settings).values({ key, value: make() }).onConflictDoNothing();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  return row.value;
}
export const randomSecret = () => randomBytes(48).toString('base64url');
export { schema, sql };
