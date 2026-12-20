/** Views de compra (F03): página pública do evento e "Meus ingressos". */
import type { User } from '../auth/types.js';
import type { PublicEvent } from '../events/types.js';
import { SOLD_OUT } from '../events/views.js';
import { formatDateTimeBR } from '../lib/dates.js';
import { html, layout } from '../lib/html.js';
import { formatBRL } from '../lib/money.js';
import { PURCHASE_MSG } from './service.js';
import { STATUS_LABEL, type UserTicket } from './types.js';

export type EventPageOptions = { error?: string };

function purchaseBlock(event: PublicEvent, user: User | null) {
  if (event.availableSeats <= 0) return html`<p><strong class="esgotado" id="esgotado">${SOLD_OUT}</strong></p>`;
  if (!user) {
    return html`<p><a href="/login?next=${encodeURIComponent(`/events/${event.id}`)}" id="entrar-para-comprar">Entre para comprar</a></p>`;
  }
  if (user.role !== 'participant') return html`<p>Organizadores não compram ingressos.</p>`;
  return html`<form method="post" action="/events/${event.id}/purchase" id="comprar">
  <label for="cardNumber">Número do cartão (16 dígitos)</label>
  <input id="cardNumber" name="cardNumber" inputmode="numeric" autocomplete="cc-number" maxlength="19" required>
  <p><button type="submit">Comprar</button></p>
</form>`;
}

/** GET /events/:id (e re-render de erro do POST de compra). */
export function renderEventPage(event: PublicEvent, user: User | null, opts: EventPageOptions = {}): string {
  const body = html`<h1>${event.name}</h1>
${opts.error ? html`<div class="error" id="errors" role="alert"><p>${opts.error}</p></div>` : ''}
<dl id="evento" data-event-id="${event.id}">
  <dt>Data</dt><dd data-field="startsAt">${formatDateTimeBR(event.startsAt)}</dd>
  <dt>Local</dt><dd data-field="venue">${event.venue}</dd>
  <dt>Preço</dt><dd data-field="price">${formatBRL(event.priceCents)}</dd>
  <dt>Vagas disponíveis</dt><dd data-field="availableSeats">${event.availableSeats}</dd>
</dl>
${purchaseBlock(event, user)}
<p><a href="/">Voltar para a vitrine</a></p>`;
  return layout({ title: event.name, body, user });
}

/** 404 "Evento não disponível" (inexistente, rascunho ou cancelado), sem dados do evento. */
export function renderEventNotAvailable(user: User | null): string {
  return layout({
    title: PURCHASE_MSG.eventNotAvailable,
    body: html`<h1>${PURCHASE_MSG.eventNotAvailable}</h1><p><a href="/">Voltar para a vitrine</a></p>`,
    user,
  });
}

/** GET /my/tickets */
export function renderMyTickets(tickets: UserTicket[], user: User | null): string {
  const body = html`<h1>Meus ingressos</h1>
${tickets.length
  ? html`<table id="ingressos">
  <thead><tr><th>Evento</th><th>Data</th><th>Status</th><th>Código</th></tr></thead>
  <tbody>${tickets.map(
    (t) => html`<tr data-ticket-id="${t.id}" data-status="${t.status}">
    <td data-field="event">${t.eventName}</td>
    <td data-field="startsAt">${formatDateTimeBR(t.eventStartsAt)}</td>
    <td data-field="status">${STATUS_LABEL[t.status]}</td>
    <td data-field="code"><code>${t.code}</code></td>
  </tr>`,
  )}</tbody>
</table>`
  : html`<p>Você ainda não tem ingressos.</p>`}
<p><a href="/">Ver eventos na vitrine</a></p>`;
  return layout({ title: 'Meus ingressos', body, user });
}
