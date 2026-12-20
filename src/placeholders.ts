/**
 * Placeholder de F01 para "/" (Vitrine); "/org/events" já é de F02 (src/events/routes.ts).
 * Existem só para a navegação e a guarda serem testáveis; F02 apaga este arquivo
 * e a linha correspondente em src/app.ts ao registrar as rotas reais.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from './app.js';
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

};
