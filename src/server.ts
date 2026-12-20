import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { migrate } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { startGatewayWorker } from './purchases/worker.js';
import { runSeed } from './seed.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createPool(config.databaseUrl);

  const applied = await migrate(db);
  if (applied.length) console.log(`Migrações aplicadas: ${applied.join(', ')}`);
  await runSeed(db);
  console.log('Seed aplicada.');

  const app = buildApp({ db, config, logger: true });
  // F03: aplica as respostas do gateway simulado persistidas em payment_attempts.
  const worker = startGatewayWorker(db, {
    pollMs: config.workerPollMs,
    onError: (err) => app.log.error({ err }, 'erro no worker do gateway'),
  });

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info(`${signal} recebido, encerrando`);
    try {
      await worker.stop();
      await app.close();
      await db.end();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: '0.0.0.0', port: config.port });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
