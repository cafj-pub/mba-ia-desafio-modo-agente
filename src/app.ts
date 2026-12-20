import Fastify, { type FastifyInstance } from 'fastify';
import formbody from '@fastify/formbody';
import cookie from '@fastify/cookie';
import type { Config } from './config.js';
import type { Db } from './db/pool.js';

/** Dependências injetadas em buildApp e repassadas a cada plugin de rotas de feature. */
export type AppDeps = {
  db: Db;
  config: Config;
  logger?: boolean;
};

/** Opções recebidas por todo plugin de rotas registrado aqui: `app.register(plugin, deps)`. */
export type RouteDeps = { db: Db; config: Config };

/**
 * Monta a aplicação (sem listen). Usada pelo server.ts e pelos testes (app.inject).
 * Cada feature registra suas rotas com UMA linha na seção "Rotas por feature".
 */
export function buildApp({ db, config, logger = false }: AppDeps): FastifyInstance {
  const app = Fastify({ logger });
  const deps: RouteDeps = { db, config };

  app.register(formbody);
  app.register(cookie);

  app.get('/healthz', async () => ({ ok: true }));

  // ---- Rotas por feature (uma linha por feature) ----
  void deps;

  return app;
}
