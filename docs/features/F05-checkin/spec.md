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

## Desvios e detalhes registrados na implementação
1. **Serviço** exporta `CHECKIN_MSG` (as 5 mensagens de R10), `CheckinResultKind` e `CheckinResult`. `checkIn(db, eventId, rawCode: unknown)` aceita o valor cru do formulário; código vazio/ausente → `invalid` sem abrir transação. O ingresso é lido com uma consulta própria `SELECT id, event_id, status, checked_in_at … FOR UPDATE` (normalizado com `normalizeTicketCode` de F03), e o status do evento é lido **sem** travar a linha do evento, depois de travar o ingresso — não há ordem de travas conflitante com F06 (evento → ingressos) nem com o worker (só ingresso). O `UPDATE` grava também `updated_at = now()`.
2. **Rota**: após o `checkIn`, relê o evento com `getOwnedEvent` para a página refletir o estado atual (ex.: cancelado em paralelo). Corpo sem `code` → "Ingresso inválido para este evento" (200).
3. **Seção**: `<p id="checkin-result" class="notice|error" data-ok="true|false" role="status">`; campo `<input id="checkin-code" name="code">`. O campo aparece também em evento cancelado (resposta "Evento cancelado" via R10).
4. **Teste de F02 ajustado**: `test/f02-events.test.ts` ("stubs retornam string vazia") deixou de exigir `''` de `renderCheckinSection` (agora só exige string), pois o stub foi substituído.
5. **Testes** (`test/f05-checkin.test.ts`): ingressos confirmados/recusados criados com `purchaseTicket(…, { delayScale: 0 })` + `processDueAttempts`; pendentes com cartão 0003 e `delayScale: 1`; um caso usa o worker real (`startTestWorker`) e a compra HTTP da vitrine. Cancelamento por SQL (F06 paralela). Há também um teste de concorrência (10 check-ins simultâneos do mesmo código → exatamente 1 "Entrada liberada").
