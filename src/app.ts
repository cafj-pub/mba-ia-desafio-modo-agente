import Fastify, { type FastifyInstance } from 'fastify';
import formbody from '@fastify/formbody';
import cookie from '@fastify/cookie';
import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import { authRoutes } from './auth/routes.js';
import { registerSessions } from './auth/session.js';
import { html, layout } from './lib/html.js';
import { eventRoutes } from './events/routes.js';
import { showcaseRoutes } from './events/showcase.js';
import { purchaseRoutes } from './purchases/routes.js';
import { checkinRoutes } from './checkin/routes.js';
import { partnerRoutes } from './partner/routes.js';
import { cancellationRoutes } from './cancellation/routes.js';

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
  registerSessions(app, db); // request.user em todas as rotas (inclusive 404)

  app.get('/healthz', { logLevel: 'silent' }, async () => ({ ok: true }));

  // ---- Rotas por feature (uma linha por feature) ----
  app.register(authRoutes, deps); // F01: /login, /signup, /logout
  app.register(eventRoutes, deps); // F02: /org/events, /org/events/new, /org/events/:id{,/edit,/publish}
  app.register(showcaseRoutes, deps); // F02: vitrine /
  app.register(purchaseRoutes, deps); // F03: /events/:id, /events/:id/purchase, /my/tickets
  app.register(checkinRoutes, deps); // F05: POST /org/events/:id/checkin
  app.register(partnerRoutes, { ...deps, prefix: '/api/partner' }); // F04: API JSON de parceiros (X-Api-Key)
  app.register(cancellationRoutes, deps); // F06: /org/events/:id/cancel

  app.setNotFoundHandler(async (request, reply) => {
    return reply
      .code(404)
      .type('text/html; charset=utf-8')
      .send(layout({ title: 'Não encontrado', body: html`<h1>Página não encontrada</h1>`, user: request.user }));
  });

  return app;
}
