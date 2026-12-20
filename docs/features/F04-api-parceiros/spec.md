# F04 — API de parceiros · Spec

PRD: F04-AC1..AC6, XF-05..XF-08. Consome P01.1, P02.3, P02.5, P03.1–P03.3. Contrato HTTP fixo pelo brief.

## Decisões técnicas
1. **Plugin** `src/partner/routes.ts` registrado em `app.ts` com `prefix: '/api/partner'` (encapsulado: hooks e error handler valem só para ele).
2. **Autenticação**: hook `onRequest` (roda **antes** do parse do corpo) compara `X-Api-Key` com `config.partnerApiKey` usando `timingSafeEqual` sobre buffers de mesmo tamanho; ausente/diferente → `401 {"error":"unauthorized"}`. Vale para as três rotas, inclusive com corpo inválido.
3. **Erros de parse**: `setErrorHandler` do plugin — corpo JSON malformado, content-type não suportado ou corpo vazio na compra → `422 {"error":"invalid_request"}`; demais erros → 500 `{"error":"internal_error"}`. `setNotFoundHandler` → `404 {"error":"not_found"}` (após auth).
4. **`GET /events`** → 200 com array de `listPublicEvents` mapeado para `{ id, name, startsAt: toIsoBrt(starts_at), priceCents, availableSeats }`.
5. **`POST /events/:eventId/purchases`** — ordem de verificação (após a chave):
   1. corpo é objeto; `buyerEmail` é string que casa `^[^\s@]+@[^\s@]+\.[^\s@]+$`; `cardNumber` é string `^\d{16}$` → senão `422 invalid_request`;
   2. `purchaseTicket(db, { eventId, cardNumber, buyerEmail, channel: 'partner' })` (sem `userId`);
   3. `event_not_available` → `404 {"error":"event_not_available"}`; `sold_out` → `409 {"error":"sold_out"}`;
   4. ok → `202 { ticketId, code, status: "pending" }`.
   A concorrência é garantida pelo `FOR UPDATE` de F03 (mesmo caminho da vitrine).
6. **`GET /tickets/:ticketId`** → `getTicketById`; inexistente → `404 {"error":"ticket_not_found"}`; ok → `200 { ticketId, code, eventId, status, checkedIn: checked_in_at !== null }`. Vale para ingressos de qualquer canal.
7. **Testes** `test/f04-partner.test.ts`: contrato de campos e status, 401 nas 3 rotas (sem e com chave errada), ordem dos erros (corpo inválido em evento inexistente → 422; evento rascunho → 404; lotado → 409), JSON malformado → 422, duas rodadas de 30 compras simultâneas via `app.inject` (5×202, 25×409), compra pela API ocupa vaga e recusa libera (XF-07), consulta de ingresso da vitrine (XF-08).
8. **Script de prova** `scripts/burst.sh <eventId> [n]`: dispara a rajada do passo 15 do fluxo com `xargs -P` e imprime a contagem por status.
