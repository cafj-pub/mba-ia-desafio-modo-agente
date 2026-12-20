import type { Db } from '../db/pool.js';
import { newId } from '../lib/ids.js';
import type { Role, User } from './types.js';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function findUserByEmail(db: Db, email: string): Promise<(User & { passwordHash: string }) | null> {
  const { rows } = await db.query<User & { passwordHash: string }>(
    'SELECT id, name, email, role, password_hash AS "passwordHash" FROM users WHERE email = $1',
    [normalizeEmail(email)],
  );
  return rows[0] ?? null;
}

/** Cria usuário; retorna null se o e-mail já existe. */
export async function createUser(
  db: Db,
  input: { name: string; email: string; passwordHash: string; role: Role },
): Promise<User | null> {
  const { rows } = await db.query<User>(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, name, email, role`,
    [newId('usr'), input.name, normalizeEmail(input.email), input.passwordHash, input.role],
  );
  return rows[0] ?? null;
}
