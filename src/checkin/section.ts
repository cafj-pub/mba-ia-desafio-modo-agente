/**
 * Seção "Check-in" da página de gestão (F05). Formulário de código e, após um POST,
 * o resultado de R10 em `<p id="checkin-result">`. O campo continua disponível em evento
 * cancelado (a resposta será "Evento cancelado", conforme a ordem de R10).
 */
import type { ManageCtx } from '../events/manage-context.js';
import { html } from '../lib/html.js';

export async function renderCheckinSection(ctx: ManageCtx): Promise<string> {
  const flash = ctx.flash?.kind === 'checkin' ? ctx.flash : null;
  return html`<section id="checkin">
<h2>Check-in</h2>
${flash
  ? html`<p id="checkin-result" class="${flash.ok ? 'notice' : 'error'}" data-ok="${flash.ok ? 'true' : 'false'}" role="status">${flash.message}</p>`
  : ''}
<form method="post" action="/org/events/${ctx.event.id}/checkin">
<label for="checkin-code">Código do ingresso</label>
<input id="checkin-code" name="code" autocomplete="off" autocapitalize="characters" required>
<p><button type="submit">Validar entrada</button></p>
</form>
</section>`.toString();
}
