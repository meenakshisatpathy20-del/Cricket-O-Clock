// Two shared logins for judges, printed in the README. Because anyone can use them, they can do little harm:
// the test admin may bowl a limited number of balls a minute, but can't read crash reports or remove a fan's message alone.
import { hash } from '@node-rs/argon2';
import { config } from './config.ts';
import { db, schema as t } from './db/index.ts';

const DOMAIN = '@test.cricketoclock.app';
const LOGINS = [
  { email: `fan${DOMAIN}`, password: 'howzat-fan', name: 'Test Fan', role: 'fan' },
  { email: `admin${DOMAIN}`, password: 'howzat-admin', name: 'Test Admin', role: 'admin' },
] as const;
export const isTestLogin = (email: string) => email.endsWith(DOMAIN);
/** Balls a minute for the shared admin: enough to finish an innings, too few to flood the match. */
export const TEST_ADMIN_BALLS = 60;

export async function addTestLogins() {
  if (!config.testLogins) return;
  for (const { password, ...u } of LOGINS) {
    const passwordHash = await hash(password);
    await db.insert(t.users).values({ ...u, passwordHash }).onConflictDoUpdate({ target: t.users.email, set: { passwordHash, name: u.name, role: u.role } });
  }
}
