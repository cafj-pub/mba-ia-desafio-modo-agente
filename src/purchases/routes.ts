/**
 * Rotas de compra (F03): página pública do evento, compra pela vitrine e "Meus ingressos".
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteDeps } from '../app.js';
import { requireParticipant } from '../auth/guards.js';
import { getPublicEvent } from '../events/service.js';
import { listUserTickets, PURCHASE_MSG, purchaseTicket } from './service.js';
import { renderEventNotAvailable, renderEventPage, renderMyTickets } from './views.js';

type IdParams = { Params: { id: string } };

const HTML_TYPE = 'text/html; charset=utf-8';

/**
 * Guarda do POST de compra: visitante volta à página do evento após o login
 * (`/login?next=/events/:id`, não a URL do POST); organizador → 403 (requireParticipant).
 */
async function requireBuyer(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) {
    const id = (request.params as { id: string }).id;
    return reply.redirect(`/login?next=${encodeURIComponent(`/events/${id}`)}`, 302);
  }
  return requireParticipant(request, reply);
}

function cardField(body: unknown): string {
  const v = (body as Record<string, unknown> | undefined)?.cardNumber;
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' ? s.trim() : '';
}

export const purchaseRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db, config }) => {
  const notAvailable = (request: FastifyRequest, reply: FastifyReply) =>
    reply.code(404).type(HTML_TYPE).send(renderEventNotAvailable(request.user));

  app.get<IdParams>('/events/:id', async (request, reply) => {
    const event = await getPublicEvent(db, request.params.id);
    if (!event) return notAvailable(request, reply);
    return reply.type(HTML_TYPE).send(renderEventPage(event, request.user));
  });

  app.post<IdParams>('/events/:id/purchase', { preHandler: requireBuyer }, async (request, reply) => {
    const user = request.user!;
    const cardNumber = cardField(request.body);
    const result = await purchaseTicket(
      db,
      { eventId: request.params.id, cardNumber, buyerEmail: user.email, userId: user.id, channel: 'web' },
      { delayScale: config.gatewayDelayScale },
    );
    if (result.ok) return reply.redirect('/my/tickets', 303);
    if (result.error === 'event_not_available') return notAvailable(request, reply);

    const event = await getPublicEvent(db, request.params.id);
    if (!event) return notAvailable(request, reply);
    if (result.error === 'sold_out') {
      return reply
        .code(409)
        .type(HTML_TYPE)
        .send(renderEventPage({ ...event, availableSeats: 0 }, user, { error: PURCHASE_MSG.soldOut }));
    }
    return reply
      .code(422)
      .type(HTML_TYPE)
      .send(renderEventPage(event, user, { error: PURCHASE_MSG.invalidCard }));
  });

  app.get('/my/tickets', { preHandler: requireParticipant }, async (request, reply) => {
    const tickets = await listUserTickets(db, request.user!.id);
    return reply.type(HTML_TYPE).send(renderMyTickets(tickets, request.user));
  });
};
