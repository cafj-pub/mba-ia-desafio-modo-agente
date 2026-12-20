/** Vitrine pública `GET /` (F02): só eventos publicados (rascunho e cancelado ficam de fora). */
import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from '../app.js';
import { listPublicEvents } from './service.js';
import { renderShowcase } from './views.js';

export const showcaseRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db }) => {
  app.get('/', async (request, reply) => {
    const events = await listPublicEvents(db);
    return reply.type('text/html; charset=utf-8').send(renderShowcase(events, request.user));
  });
};
