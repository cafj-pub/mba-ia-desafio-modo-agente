/**
 * Views de eventos (F02): lista do organizador, formulário, página de gestão, 404 e vitrine.
 *
 * Para outras features (F05/F06/F07):
 *   - `renderManagePage(ctx, opts)` → `{ status, html }` (página de gestão completa).
 *   - `sendManagePage(reply, ctx, opts)` → envia a página com o status (padrão 200).
 *   - `sendEventNotFound(reply, user)` → 404 "Evento não encontrado" sem dados do evento.
 */
import type { FastifyReply } from 'fastify';
import type { User } from '../auth/types.js';
import { renderCancelSection } from '../cancellation/section.js';
import { renderCheckinSection } from '../checkin/section.js';
import { renderDashboardSection } from '../dashboard/section.js';
import { formatDateTimeBR, toInputValue } from '../lib/dates.js';
import { html, layout, raw, type SafeHtml } from '../lib/html.js';
import { formatBRL } from '../lib/money.js';
import type { ManageCtx } from './manage-context.js';
import type { EventFormValues } from './service.js';
import { EVENT_STATUS_LABEL, type EventRow, type PublicEvent } from './types.js';

export const EVENT_NOT_FOUND = 'Evento não encontrado';
export const SOLD_OUT = 'Ingressos esgotados';

const HTML_TYPE = 'text/html; charset=utf-8';

/** 12345 → "123,45" (valor para o campo de preço). */
export function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)},${(cents % 100).toString().padStart(2, '0')}`;
}

/** Valores do formulário a partir de um evento existente. */
export function eventToFormValues(event: EventRow): EventFormValues {
  return {
    name: event.name,
    venue: event.venue,
    startsAt: toInputValue(event.startsAt),
    capacity: String(event.capacity),
    price: centsToInput(event.priceCents),
  };
}

function messages(errors?: string[], notice?: string): SafeHtml {
  return html`${errors?.length
    ? html`<div class="error" id="errors" role="alert">${errors.map((e) => html`<p>${e}</p>`)}</div>`
    : ''}${notice ? html`<p class="notice" id="notice">${notice}</p>` : ''}`;
}

function eventFields(v: EventFormValues): SafeHtml {
  return html`
    <label for="name">Nome</label>
    <input id="name" name="name" value="${v.name}" required>
    <label for="venue">Local</label>
    <input id="venue" name="venue" value="${v.venue}" required>
    <label for="startsAt">Data e hora de início (horário de Brasília)</label>
    <input id="startsAt" name="startsAt" type="datetime-local" value="${v.startsAt}" required>
    <label for="capacity">Lotação</label>
    <input id="capacity" name="capacity" type="number" min="1" step="1" value="${v.capacity}" required>
    <label for="price">Preço (R$)</label>
    <input id="price" name="price" inputmode="decimal" placeholder="100,00" value="${v.price}" required>`;
}

/** GET /org/events */
export function renderEventList(events: EventRow[], user: User | null): string {
  const body = html`<h1>Meus eventos</h1>
<p><a href="/org/events/new">Novo evento</a></p>
${events.length
  ? html`<table id="eventos">
  <thead><tr><th>Nome</th><th>Data</th><th>Status</th><th></th></tr></thead>
  <tbody>${events.map(
    (e) => html`<tr data-event-id="${e.id}"><td>${e.name}</td><td>${formatDateTimeBR(e.startsAt)}</td><td>${EVENT_STATUS_LABEL[e.status]}</td><td><a href="/org/events/${e.id}">Gerenciar</a></td></tr>`,
  )}</tbody>
</table>`
  : html`<p>Você ainda não criou eventos.</p>`}`;
  return layout({ title: 'Meus eventos', body, user });
}

const EMPTY_FORM: EventFormValues = { name: '', venue: '', startsAt: '', capacity: '', price: '' };

/** GET /org/events/new (e re-render 422 do POST). */
export function renderNewEventPage(user: User | null, values: EventFormValues = EMPTY_FORM, errors?: string[]): string {
  const body = html`<h1>Novo evento</h1>
${messages(errors)}
<form method="post" action="/org/events">
${eventFields(values)}
<p><button type="submit">Criar evento</button></p>
</form>
<p><a href="/org/events">Voltar para Meus eventos</a></p>`;
  return layout({ title: 'Novo evento', body, user });
}

export type ManagePageOptions = {
  /** Status HTTP da resposta (padrão 200). */
  status?: number;
  /** Mensagens de erro exibidas no topo (`#errors`). */
  errors?: string[];
  /** Mensagem de sucesso exibida no topo (`#notice`). */
  notice?: string;
  /** Valores para re-preencher o formulário de edição (padrão: dados do evento). */
  values?: EventFormValues;
};

/**
 * Página de gestão completa. `ctx.flash` é repassado às seções (cada uma mostra o seu `kind`);
 * `errors`/`notice` aparecem no topo da página.
 */
export async function renderManagePage(
  ctx: ManageCtx,
  opts: ManagePageOptions = {},
): Promise<{ status: number; html: string }> {
  const { event } = ctx;
  const [dashboard, checkin, cancel] = await Promise.all([
    renderDashboardSection(ctx),
    renderCheckinSection(ctx),
    renderCancelSection(ctx),
  ]);
  const cancelled = event.status === 'cancelled';
  const body = html`<h1>${event.name}</h1>
${messages(opts.errors, opts.notice)}
<dl id="evento">
  <dt>Status</dt><dd data-field="status">${EVENT_STATUS_LABEL[event.status]}</dd>
  <dt>Data</dt><dd data-field="startsAt">${formatDateTimeBR(event.startsAt)}</dd>
  <dt>Local</dt><dd data-field="venue">${event.venue}</dd>
  <dt>Lotação</dt><dd data-field="capacity">${event.capacity}</dd>
  <dt>Preço</dt><dd data-field="price">${formatBRL(event.priceCents)}</dd>
</dl>
${event.status === 'draft'
  ? html`<form method="post" action="/org/events/${event.id}/publish" id="publicar"><button type="submit">Publicar</button></form>`
  : ''}
${event.status === 'published' ? html`<p>Publicado na vitrine: <a href="/events/${event.id}">ver página do evento</a></p>` : ''}
${cancelled
  ? html`<p class="error" id="evento-cancelado">Evento cancelado</p>`
  : html`<section id="editar">
<h2>Editar evento</h2>
<form method="post" action="/org/events/${event.id}/edit">
${eventFields(opts.values ?? eventToFormValues(event))}
<p><button type="submit">Salvar alterações</button></p>
</form>
</section>`}
${raw(dashboard)}
${raw(checkin)}
${raw(cancel)}
<p><a href="/org/events">Voltar para Meus eventos</a></p>`;
  return { status: opts.status ?? 200, html: layout({ title: event.name, body, user: ctx.user }) };
}

/** Envia a página de gestão: `return sendManagePage(reply, ctx, { status: 409, errors: ['…'] })`. */
export async function sendManagePage(reply: FastifyReply, ctx: ManageCtx, opts: ManagePageOptions = {}) {
  const page = await renderManagePage(ctx, opts);
  return reply.code(page.status).type(HTML_TYPE).send(page.html);
}

/** 404 "Evento não encontrado" sem nenhum dado do evento (inexistente ou de outro organizador). */
export function sendEventNotFound(reply: FastifyReply, user: User | null) {
  return reply
    .code(404)
    .type(HTML_TYPE)
    .send(layout({ title: EVENT_NOT_FOUND, body: html`<h1>${EVENT_NOT_FOUND}</h1>`, user }));
}

/** Vitrine GET / */
export function renderShowcase(events: PublicEvent[], user: User | null): string {
  const body = html`<h1>Vitrine</h1>
${events.length
  ? html`<ul id="vitrine">${events.map(
      (e) => html`<li class="evento" data-event-id="${e.id}">
  <h2><a href="/events/${e.id}">${e.name}</a></h2>
  <p><span data-field="startsAt">${formatDateTimeBR(e.startsAt)}</span> · <span data-field="venue">${e.venue}</span></p>
  <p>Preço: <span data-field="price">${formatBRL(e.priceCents)}</span></p>
  <p>${e.availableSeats > 0
    ? html`Vagas disponíveis: <span data-field="availableSeats">${e.availableSeats}</span>`
    : html`<strong class="esgotado" data-field="availableSeats" data-value="0">${SOLD_OUT}</strong>`}</p>
  <p><a href="/events/${e.id}">Ver evento</a></p>
</li>`,
    )}</ul>`
  : html`<p>Nenhum evento publicado no momento.</p>`}`;
  return layout({ title: 'Vitrine', body, user });
}
