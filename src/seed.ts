import { pathToFileURL } from 'node:url';
import { hashPassword } from './auth/password.js';
import type { Role } from './auth/types.js';
import { loadConfig } from './config.js';
import { createPool, type Db } from './db/pool.js';
import { newId } from './lib/ids.js';

/** Contas fictícias de desenvolvimento (ver docs/architecture.md). */
export const SEED_PASSWORD = 'catraca123';
export const SEED_ACCOUNTS = {
  organizerA: { name: 'Organizador A', email: 'organizador.a@catraca.test', role: 'organizer' },
  organizerB: { name: 'Organizador B', email: 'organizador.b@catraca.test', role: 'organizer' },
  participant: { name: 'Participante Seed', email: 'participante@catraca.test', role: 'participant' },
} as const satisfies Record<string, { name: string; email: string; role: Role }>;

// Hash calculado uma vez por processo (scrypt é caro; a seed roda a cada resetDb nos testes).
let seedHash: Promise<string> | null = null;

/** Upsert idempotente das contas da seed: pode rodar quantas vezes for preciso. */
export async function runSeed(db: Db): Promise<void> {
  seedHash ??= hashPassword(SEED_PASSWORD);
  const passwordHash = await seedHash;
  for (const account of Object.values(SEED_ACCOUNTS)) {
    await db.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
      [newId('usr'), account.name, account.email, passwordHash, account.role],
    );
  }
}

// Executável diretamente: `node dist/seed.js` (migrações já aplicadas).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = createPool(loadConfig().databaseUrl);
  runSeed(db)
    .then(() => console.log('Seed aplicada.'))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.end());
}
