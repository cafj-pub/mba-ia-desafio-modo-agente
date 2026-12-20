import { setupTestDb } from './helpers.js';

/** Vitest globalSetup: aplica as migrações no banco de teste uma única vez. */
export default async function setup(): Promise<void> {
  await setupTestDb();
}
