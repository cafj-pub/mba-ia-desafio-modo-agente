/**
 * Seção de cancelamento da página de gestão (F06; substitui o stub de F02).
 * - publicado → aviso de irreversibilidade + form POST com botão "Cancelar evento";
 * - cancelado → "Evento cancelado em dd/mm/aaaa hh:mm";
 * - rascunho → nada.
 */
import type { ManageCtx } from '../events/manage-context.js';
import { formatDateTimeBR } from '../lib/dates.js';
import { html } from '../lib/html.js';

export async function renderCancelSection(ctx: ManageCtx): Promise<string> {
  const { event } = ctx;
  if (event.status === 'published') {
    return html`<section id="cancelamento">
<h2>Cancelar evento</h2>
<p>O cancelamento é irreversível: o evento sai da vitrine, ingressos confirmados são estornados e pendentes são cancelados.</p>
<form method="post" action="/org/events/${event.id}/cancel" onsubmit="return confirm('Cancelar este evento? Esta ação não pode ser desfeita.')">
<p><button type="submit">Cancelar evento</button></p>
</form>
</section>`.toString();
  }
  if (event.status === 'cancelled') {
    const when = event.cancelledAt ? html` em ${formatDateTimeBR(event.cancelledAt)}` : '';
    return html`<section id="cancelamento"><p data-field="cancelledAt">Evento cancelado${when}</p></section>`.toString();
  }
  return '';
}
