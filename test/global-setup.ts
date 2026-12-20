import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';

/** Vitest globalSetup: aplica as migrações no banco de teste uma única vez. */
export default async function setup(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definido: rode os testes via ./scripts/gates.sh');
  const db = createPool(url);
  try {
    await migrate(db);
  } finally {
    await db.end();
  }
}
