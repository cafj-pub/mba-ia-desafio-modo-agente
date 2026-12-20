# F05 — Check-in · Spec

PRD: F05-AC1..AC6, XF-09..XF-11. Consome P01.4, P02.4, P03.3.

## Decisões técnicas
1. **Serviço** `src/checkin/service.ts` — `checkIn(db, eventId, rawCode)`; numa transação, seguindo **a ordem de R10** (a primeira verdadeira vence):
   ```
   code = rawCode.trim().toUpperCase()
   ticket = SELECT … FROM tickets WHERE code = $code FOR UPDATE
   1. !ticket || ticket.event_id ≠ eventId          → "Ingresso inválido para este evento"
   2. event.status = 'cancelled' (lido na transação) → "Evento cancelado"
   3. ticket.status ≠ 'confirmed'                    → "Ingresso não confirmado"
   4. ticket.checked_in_at ≠ null                    → "Ingresso já utilizado"
   5. UPDATE tickets SET checked_in_at = now()       → "Entrada liberada"
   ```
   Retorna `{ result: 'invalid'|'cancelled'|'not_confirmed'|'used'|'ok', message }`. O `FOR UPDATE` no ingresso impede dois check-ins simultâneos do mesmo código de ambos liberarem.
2. **Rota** `POST /org/events/:id/checkin` (`src/checkin/routes.ts`, registrada em `app.ts`): `requireOrganizer` → `getOwnedEvent` (outro organizador → 404 "Evento não encontrado", sem tocar no ingresso) → `checkIn` → re-renderiza a página de gestão (`renderManagePage`) com status 200 e `flash = { kind: 'checkin', message, ok: result === 'ok' }`.
3. **Seção** `src/checkin/section.ts` (substitui o stub de F02): `<section id="checkin"><h2>Check-in</h2>` com form (`code`, botão "Validar entrada") e, se `flash.kind === 'checkin'`, `<p id="checkin-result">mensagem</p>`. Em evento cancelado o campo continua disponível (vale a lista de R10, que responde "Evento cancelado").
4. **Testes** `test/f05-checkin.test.ts`: cada mensagem, a ordem (casos de precedência do F05-AC6), código em minúsculas aceito, ingressos criados via `purchaseTicket` de F03 (vitrine e partner), acesso de B (404) e participante (403) sem efeito.
