import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../db/pool.js';
import type { User } from './types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Usuário logado (ou null). Preenchido pelo hook global de sessão em toda rota. */
    user: User | null;
  }
}

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function createSession(db: Db, userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)', [
    token,
    userId,
    new Date(Date.now() + SESSION_TTL_MS),
  ]);
  return token;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token = $1', [token]);
}

export async function getSessionUser(db: Db, token: string): Promise<User | null> {
  const { rows } = await db.query<User>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = $1 AND s.expires_at > now()`,
    [token],
  );
  return rows[0] ?? null;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

/**
 * Registra no app raiz (antes das rotas) o decorator `request.user` e o hook
 * global preHandler que carrega o usuário a partir do cookie `sid`.
 */
export function registerSessions(app: FastifyInstance, db: Db): void {
  app.decorateRequest('user', null);
  app.addHook('preHandler', async (request) => {
    request.user = null;
    const token = request.cookies?.[SESSION_COOKIE];
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return;
    request.user = await getSessionUser(db, token);
  });
}
