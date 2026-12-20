/**
 * Rota de check-in (F05): `POST /org/events/:id/checkin`.
 * requireOrganizer (visitante → 302 login; participante → 403) → getOwnedEvent
 * (outro organizador → 404 sem tocar no ingresso) → checkIn → página de gestão com o resultado.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from '../app.js';
import { requireOrganizer } from '../auth/guards.js';
import { getOwnedEvent } from '../events/service.js';
import { sendEventNotFound, sendManagePage } from '../events/views.js';
import { checkIn } from './service.js';

type IdParams = { Params: { id: string }; Body: Record<string, unknown> | undefined };

export const checkinRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db }) => {
  app.post<IdParams>('/org/events/:id/checkin', { preHandler: requireOrganizer }, async (request, reply) => {
    const owned = await getOwnedEvent(db, request.user!.id, request.params.id);
    if (!owned) return sendEventNotFound(reply, request.user);
    const { result, message } = await checkIn(db, owned.id, request.body?.code);
    // Relê o evento para a página refletir o estado atual (ex.: cancelado durante o check-in).
    const event = (await getOwnedEvent(db, request.user!.id, owned.id)) ?? owned;
    return sendManagePage(
      reply,
      { db, event, user: request.user, flash: { kind: 'checkin', message, ok: result === 'ok' } },
      { status: 200 },
    );
  });
};
