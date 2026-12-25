import { hash, verify } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';
import { and, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { isGuest } from '../shared/guest.ts';
import { config } from './config.ts';
import { db, randomSecret, schema as t, settingOr } from './db/index.ts';

export interface User { id: string; email: string; name: string; role: 'fan' | 'admin'; shirt: string | null }
type Row = typeof t.users.$inferSelect;
const safe = (u: Row): User => ({ id: u.id, email: u.email, name: u.name, role: u.role === 'admin' ? 'admin' : 'fan', shirt: u.shirt });

let secret: Uint8Array;
let decoyHash: string;

export async function startAuth() {
  if (config.production && config.jwtSecret && config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  secret = new TextEncoder().encode(config.jwtSecret ?? await settingOr('jwt_secret', randomSecret));
  decoyHash = await hash(randomSecret());
  if (config.admin) {
    const passwordHash = await hash(config.admin.password);
    await db.insert(t.users).values({ email: config.admin.email, name: 'Match Admin', passwordHash, role: 'admin' })
      .onConflictDoUpdate({ target: t.users.email, set: { passwordHash, role: 'admin' } });
  }
}

const tokenFor = (u: User) => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(u.id).setIssuedAt().setExpirationTime('30d').sign(secret);

/** Returns null if the email is taken. The role is always "fan": nothing in the request can change it. */
export async function signUp(email: string, password: string, name: string) {
  const [row] = await db.insert(t.users).values({ email, name, passwordHash: await hash(password), role: 'fan' }).onConflictDoNothing().returning();
  return row ? { token: await tokenFor(safe(row)), user: safe(row) } : null;
}

/** Gives a guest an email and password on the same account. Null if the email is taken or the account is no longer a guest. */
export async function keepGuest(user: User, email: string, password: string) {
  if (!isGuest(user) || isGuest({ email })) return null;
  const passwordHash = await hash(password);
  try {
    const [row] = await db.update(t.users).set({ email, passwordHash }).where(and(eq(t.users.id, user.id), eq(t.users.email, user.email))).returning();
    return row ? { token: await tokenFor(safe(row)), user: safe(row) } : null;
  } catch (err: any) {
    // The database allows each email once, even if two people ask at the same moment.
    if ((err.cause?.code ?? err.code) === '23505') return null;
    throw err;
  }
}

export async function logIn(email: string, password: string) {
  const [row] = await db.select().from(t.users).where(eq(t.users.email, email));
  // Check a password even for unknown emails, so the response time does not reveal who has an account.
  const ok = await verify(row?.passwordHash ?? decoyHash, password);
  return row && ok ? { token: await tokenFor(safe(row)), user: safe(row) } : null;
}

export async function wearShirt(userId: string, shirt: string): Promise<User> {
  const [row] = await db.update(t.users).set({ shirt }).where(eq(t.users.id, userId)).returning();
  return safe(row);
}

export async function userFrom(req: FastifyRequest): Promise<User | null> {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    // Read the role from the database each time, so a changed role takes effect at once.
    const [row] = await db.select().from(t.users).where(eq(t.users.id, payload.sub!));
    return row ? safe(row) : null;
  } catch { return null; }
}

declare module 'fastify' { interface FastifyRequest { user: User } }
export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  const user = await userFrom(req);
  if (!user) return reply.code(401).send({ error: 'Please log in first' });
  req.user = user;
}
export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  await requireUser(req, reply);
  if (!reply.sent && req.user.role !== 'admin') return reply.code(403).send({ error: 'Admins only' });
}
