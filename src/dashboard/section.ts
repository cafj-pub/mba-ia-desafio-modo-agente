/**
 * Seção "Painel" da página de gestão (F07, R12). Renderizada só dentro de `/org/events/:id`,
 * que já aplica `requireOrganizer` + `getOwnedEvent` (R13).
 */
import type { ManageCtx } from '../events/manage-context.js';
import { html } from '../lib/html.js';
import { formatBRL } from '../lib/money.js';
import { getDashboard } from './service.js';

export async function renderDashboardSection(ctx: ManageCtx): Promise<string> {
  const d = await getDashboard(ctx.db, ctx.event);
  return html`<section id="painel">
<h2>Painel</h2>
<dl>
  <dt>Confirmados</dt><dd data-metric="confirmed">${d.confirmed}</dd>
  <dt>Pendentes</dt><dd data-metric="pending">${d.pending}</dd>
  <dt>Check-ins</dt><dd data-metric="checkins">${d.checkins}</dd>
  <dt>Vagas disponíveis</dt><dd data-metric="available">${d.available}</dd>
  <dt>Receita</dt><dd data-metric="revenue">${formatBRL(d.revenueCents)}</dd>
  <dt>Estornados</dt><dd data-metric="refunded">${d.refunded}</dd>
</dl>
</section>`.toString();
}
