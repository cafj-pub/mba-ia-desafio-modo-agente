/**
 * API de parceiros (F04), registrada com `prefix: '/api/partner'`. Plugin encapsulado:
 * o hook de chave, o error handler e o not-found handler valem só para ele, e tudo responde JSON.
 *
 * Ordem de verificação (contrato fixo pelo brief):
 *   chave (401) → corpo inválido (422 invalid_request) → evento indisponível (404) → esgotado (409).
 * A chave é conferida em `onRequest`, que roda ANTES do parse do corpo: sem chave → 401 mesmo com JSON malformado.
 */
import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { RouteDeps } from '../app.js';
import { listPublicEvents } from '../events/service.js';
import { toIsoBrt } from '../lib/dates.js';
import { getTicketById, purchaseTicket } from '../purchases/service.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CARD_RE = /^\d{16}$/;

/** Comparação de chave em tempo constante (buffers de mesmo tamanho). */
export function isValidApiKey(received: unknown, expected: string): boolean {
  if (typeof received !== 'string' || received.length === 0 || expected.length === 0) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    timingSafeEqual(b, b); // custo equivalente, sem vazar o tamanho por tempo
    return false;
  }
  return timingSafeEqual(a, b);
}

type PurchaseBody = { buyerEmail: string; cardNumber: string };

/** Corpo da compra válido? (objeto; e-mail bem formado; cartão com exatamente 16 dígitos). */
export function parsePurchaseBody(body: unknown): PurchaseBody | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { buyerEmail, cardNumber } = body as Record<string, unknown>;
  if (typeof buyerEmail !== 'string' || !EMAIL_RE.test(buyerEmail)) return null;
  if (typeof cardNumber !== 'string' || !CARD_RE.test(cardNumber)) return null;
  return { buyerEmail, cardNumber };
}

const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error });

export const partnerRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db, config }) => {
  app.addHook('onRequest', async (request, reply) => {
    if (!isValidApiKey(request.headers['x-api-key'], config.partnerApiKey)) {
      return fail(reply, 401, 'unauthorized');
    }
  });

  app.setErrorHandler((error: { statusCode?: number; code?: string }, request, reply) => {
    // Erros do parser de corpo (JSON malformado, corpo vazio, content-type não suportado, corpo grande demais).
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) return fail(reply, 422, 'invalid_request');
    request.log.error(error);
    return fail(reply, 500, 'internal_error');
  });

  app.setNotFoundHandler((_request, reply) => fail(reply, 404, 'not_found'));

  app.get('/events', async () => {
    const events = await listPublicEvents(db);
    return events.map((e) => ({
      id: e.id,
      name: e.name,
      startsAt: toIsoBrt(e.startsAt),
      priceCents: e.priceCents,
      availableSeats: e.availableSeats,
    }));
  });

  app.post<{ Params: { eventId: string } }>('/events/:eventId/purchases', async (request, reply) => {
    const input = parsePurchaseBody(request.body);
    if (!input) return fail(reply, 422, 'invalid_request');

    const result = await purchaseTicket(db, { eventId: request.params.eventId, ...input, channel: 'partner' });
    if (!result.ok) {
      if (result.error === 'sold_out') return fail(reply, 409, 'sold_out');
      if (result.error === 'event_not_available') return fail(reply, 404, 'event_not_available');
      return fail(reply, 422, 'invalid_request'); // invalid_card: já barrado acima; defensivo
    }
    return reply.code(202).send({ ticketId: result.ticket.id, code: result.ticket.code, status: result.ticket.status });
  });

  app.get<{ Params: { ticketId: string } }>('/tickets/:ticketId', async (request, reply) => {
    const ticket = await getTicketById(db, request.params.ticketId);
    if (!ticket) return fail(reply, 404, 'ticket_not_found');
    return {
      ticketId: ticket.id,
      code: ticket.code,
      eventId: ticket.eventId,
      status: ticket.status,
      checkedIn: ticket.checkedInAt !== null,
    };
  });
};
