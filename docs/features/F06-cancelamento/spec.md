# F06 — Cancelamento de evento · Spec

PRD: F06-AC1..AC4, XF-12..XF-14. Consome P01.4, P02.2, P02.4, P02.5, P03.1, P03.2.

## Decisões técnicas
1. **Serviço** `src/cancellation/service.ts` — `cancelEvent(db, organizerId, eventId)`, numa única transação:
   ```sql
   SELECT … FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE;   -- mesma trava da compra (R07)
   -- inexistente/de outro → 'not_found'; draft → 'not_published'; cancelled → 'already_cancelled'
   UPDATE events  SET status='cancelled', cancelled_at=now(), updated_at=now() WHERE id=$1;
   UPDATE tickets SET status='refunded',  updated_at=now() WHERE event_id=$1 AND status='confirmed';
   UPDATE tickets SET status='cancelled', updated_at=now() WHERE event_id=$1 AND status='pending';
   ```
   A transição dos ingressos é **síncrona** (bem dentro dos 10 s de R11). Como a compra trava a mesma linha do evento, nenhuma compra entra "depois" do cancelamento com o evento ainda publicado.
2. **Resposta tardia do gateway**: o worker de F03 só atualiza `WHERE status='pending'`; ingressos `cancelled`/`refunded` ficam como estão. F06 não apaga `payment_attempts` — eles são processados sem efeito (prova de R11 no teste).
3. **Irreversível**: F02 já rejeita edição/publicação de `cancelled`; F06 não oferece "reabrir". `purchaseTicket` (F03) responde `event_not_available`; `listPublicEvents` exclui (só `published`).
4. **Rota** `POST /org/events/:id/cancel` (`src/cancellation/routes.ts`, registrada em `app.ts`): `requireOrganizer` → `cancelEvent`; `not_found` → 404 "Evento não encontrado"; `not_published`/`already_cancelled` → 409 com a página de gestão e mensagem ("Só eventos publicados podem ser cancelados" / "Evento já cancelado"); ok → 303 `/org/events/:id`.
5. **Seção** `src/cancellation/section.ts` (substitui stub): publicado → `<section id="cancelamento">` com aviso de irreversibilidade e form POST com botão "Cancelar evento" (`onsubmit="return confirm(…)"`); cancelado → "Evento cancelado em dd/mm/aaaa hh:mm"; rascunho → nada.
6. **Testes** `test/f06-cancel.test.ts`: transição de status (confirmado→estornado, pendente→cancelado, recusado intacto), resposta tardia ignorada (cartão final 0003 com escala de teste), vitrine/API/compra após cancelar, edição/publicação rejeitadas, B → 404 sem efeito, rascunho → 409.
