/**
 * Rota de cancelamento (F06): POST /org/events/:id/cancel.
 * R13: evento de outro organizador (ou inexistente) → 404 genérico, sem efeito.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from '../app.js';
import { requireOrganizer } from '../auth/guards.js';
import { getOwnedEvent } from '../events/service.js';
import { sendEventNotFound, sendManagePage } from '../events/views.js';
import { cancelEvent, CANCEL_MSG } from './service.js';

type IdParams = { Params: { id: string } };

export const cancellationRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db }) => {
  app.post<IdParams>('/org/events/:id/cancel', { preHandler: requireOrganizer }, async (request, reply) => {
    const organizerId = request.user!.id;
    const result = await cancelEvent(db, organizerId, request.params.id);
    if (result.ok) return reply.redirect(`/org/events/${result.event.id}`, 303);
    if (result.reason === 'not_found') return sendEventNotFound(reply, request.user);

    // Recarrega o evento (estado atual, fora da transação já encerrada) antes de re-renderizar.
    const event = await getOwnedEvent(db, organizerId, request.params.id);
    if (!event) return sendEventNotFound(reply, request.user);
    const message = result.reason === 'already_cancelled' ? CANCEL_MSG.alreadyCancelled : CANCEL_MSG.notPublished;
    return sendManagePage(reply, { db, event, user: request.user }, { status: 409, errors: [message] });
  });
};
