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

## Desvios e detalhes registrados na implementação
1. **Um único UPDATE dos ingressos** (em vez dos dois da decisão 1): `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END WHERE event_id=$1 AND status IN ('pending','confirmed')`. Com dois UPDATEs, um ingresso que o worker de F03 confirma no mesmo instante escaparia (lido como `pending` no 1º UPDATE, que não o trava, e reavaliado como `confirmed` no 2º, ficando `confirmed` num evento cancelado). Com um único UPDATE, o Postgres espera a trava da linha e reavalia a versão commitada (READ COMMITTED) → `refunded`. Sem deadlock: o worker só trava `payment_attempts` + um ingresso e nunca a linha do evento; o cancelamento trava o evento e depois os ingressos. Coberto pelo teste "corrida" em `test/f06-cancel.test.ts`.
2. **Retorno do serviço**: `cancelEvent(db, organizerId, eventId)` → `{ ok: true, event, refunded, cancelled }` | `{ ok: false, reason: 'not_found' }` | `{ ok: false, reason: 'not_published' | 'already_cancelled', event }`. Ordem: não encontrado/de outro → já cancelado → não publicado. Mensagens em `CANCEL_MSG` (`notPublished`, `alreadyCancelled`).
3. **Rota**: 409 re-renderiza a gestão com `sendManagePage(..., { status: 409, errors: [msg] })` após recarregar o evento com `getOwnedEvent`. Visitante → 302 login e participante → 403 (`requireOrganizer`). Registro em `src/app.ts`: uma linha em "Rotas por feature" + o `import` correspondente.
4. **Seção**: o texto do cancelado tem `data-field="cancelledAt"`; a seção cancelada não tem formulário.
5. **API de parceiros (F04)** não existe nesta branch (W4 paralela): os testes cobrem a recusa de compra pelo serviço `purchaseTicket` (`event_not_available`, o mesmo usado por F04) e pela vitrine; C06.7/C06.8 via API ficam para a integração.
