/**
 * Rotas do organizador (F02). Todas com `requireOrganizer`; o evento é sempre carregado
 * com o dono = organizador logado (R13): de outro organizador → 404 sem dados.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { RouteDeps } from '../app.js';
import { requireOrganizer } from '../auth/guards.js';
import {
  createEvent,
  formValues,
  getOwnedEvent,
  listOwnedEvents,
  MSG,
  publishEvent,
  updateEvent,
  validateEventInput,
} from './service.js';
import { renderEventList, renderNewEventPage, sendEventNotFound, sendManagePage } from './views.js';

type IdParams = { Params: { id: string } };
type FormBody = Record<string, unknown> | undefined;

const HTML_TYPE = 'text/html; charset=utf-8';

export const eventRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db }) => {
  app.get('/org/events', { preHandler: requireOrganizer }, async (request, reply) => {
    const events = await listOwnedEvents(db, request.user!.id);
    return reply.type(HTML_TYPE).send(renderEventList(events, request.user));
  });

  app.get('/org/events/new', { preHandler: requireOrganizer }, async (request, reply) => {
    return reply.type(HTML_TYPE).send(renderNewEventPage(request.user));
  });

  app.post('/org/events', { preHandler: requireOrganizer }, async (request, reply) => {
    const body = request.body as FormBody;
    const v = validateEventInput(body);
    if (!v.ok) {
      return reply.code(422).type(HTML_TYPE).send(renderNewEventPage(request.user, formValues(body), v.errors));
    }
    const event = await createEvent(db, request.user!.id, v.value);
    return reply.redirect(`/org/events/${event.id}`, 303);
  });

  app.get<IdParams>('/org/events/:id', { preHandler: requireOrganizer }, async (request, reply) => {
    const event = await getOwnedEvent(db, request.user!.id, request.params.id);
    if (!event) return sendEventNotFound(reply, request.user);
    return sendManagePage(reply, { db, event, user: request.user });
  });

  app.post<IdParams>('/org/events/:id/edit', { preHandler: requireOrganizer }, async (request, reply) => {
    const body = request.body as FormBody;
    const result = await updateEvent(db, request.user!.id, request.params.id, body);
    if (result.ok) return reply.redirect(`/org/events/${result.event.id}`, 303);
    if (result.reason === 'not_found') return sendEventNotFound(reply, request.user);
    const ctx = { db, event: result.event, user: request.user };
    if (result.reason === 'cancelled') return sendManagePage(reply, ctx, { status: 409, errors: result.errors });
    return sendManagePage(reply, ctx, { status: 422, errors: result.errors, values: formValues(body) });
  });

  app.post<IdParams>('/org/events/:id/publish', { preHandler: requireOrganizer }, async (request, reply) => {
    const result = await publishEvent(db, request.user!.id, request.params.id);
    if (result === 'not_found') return sendEventNotFound(reply, request.user);
    if (result === 'cancelled') {
      const event = await getOwnedEvent(db, request.user!.id, request.params.id);
      if (!event) return sendEventNotFound(reply, request.user);
      return sendManagePage(reply, { db, event, user: request.user }, { status: 409, errors: [MSG.cancelledPublish] });
    }
    return reply.redirect(`/org/events/${request.params.id}`, 303);
  });
};
