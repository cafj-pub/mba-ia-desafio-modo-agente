import type { FastifyReply, FastifyRequest } from 'fastify';
import { html, layout } from '../lib/html.js';

export const ORGANIZER_ONLY_MESSAGE = 'Acesso restrito a organizadores';
export const PARTICIPANT_ONLY_MESSAGE = 'Apenas participantes podem comprar';

function loginRedirect(request: FastifyRequest, reply: FastifyReply) {
  return reply.redirect(`/login?next=${encodeURIComponent(request.url)}`, 302);
}

function forbidden(request: FastifyRequest, reply: FastifyReply, message: string) {
  return reply
    .code(403)
    .type('text/html; charset=utf-8')
    .send(layout({ title: 'Acesso negado', body: html`<h1>${message}</h1>`, user: request.user }));
}

/** preHandler: visitante → 302 /login?next=…; não organizador → 403 "Acesso restrito a organizadores". */
export async function requireOrganizer(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return loginRedirect(request, reply);
  if (request.user.role !== 'organizer') return forbidden(request, reply, ORGANIZER_ONLY_MESSAGE);
}

/** preHandler: visitante → 302 /login?next=…; organizador → 403 "Apenas participantes podem comprar". */
export async function requireParticipant(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return loginRedirect(request, reply);
  if (request.user.role !== 'participant') return forbidden(request, reply, PARTICIPANT_ONLY_MESSAGE);
}
