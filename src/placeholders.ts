/**
 * Placeholders de F01 para "/" (Vitrine) e "/org/events" (Meus eventos).
 * Existem só para a navegação e a guarda serem testáveis; F02 apaga este arquivo
 * e a linha correspondente em src/app.ts ao registrar as rotas reais.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from './app.js';
import { requireOrganizer } from './auth/guards.js';
import { html, layout } from './lib/html.js';

export const placeholderRoutes: FastifyPluginAsync<RouteDeps> = async (app) => {
  app.get('/', async (request, reply) => {
    return reply.type('text/html; charset=utf-8').send(
      layout({
        title: 'Vitrine',
        body: html`<h1>Vitrine</h1><p>Nenhum evento publicado no momento.</p>`,
        user: request.user,
      }),
    );
  });

  app.get('/org/events', { preHandler: requireOrganizer }, async (request, reply) => {
    return reply.type('text/html; charset=utf-8').send(
      layout({
        title: 'Meus eventos',
        body: html`<h1>Meus eventos</h1><p>Você ainda não criou eventos.</p>`,
        user: request.user,
      }),
    );
  });
};
