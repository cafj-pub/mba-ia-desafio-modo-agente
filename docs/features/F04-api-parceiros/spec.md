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

## Desvios e detalhes registrados na implementação
1. **Parâmetros de rota** são `:eventId` e `:ticketId` (o brief só fixa o caminho; o comportamento é idêntico ao de `:id`).
2. **Error handler do plugin**: qualquer erro 4xx do Fastify (JSON malformado, corpo vazio com `content-type: application/json`, content-type não suportado, corpo grande demais) → `422 {"error":"invalid_request"}`; 5xx → `500 {"error":"internal_error"}` com log. Requisição sem corpo nem content-type também cai na validação → 422.
3. **Content-type**: além de JSON, `application/x-www-form-urlencoded` (já registrado globalmente por F01) é aceito na compra se tiver os mesmos campos válidos; o brief não exige rejeitá-lo.
4. **Chave**: valor vazio é tratado como ausente; tamanhos diferentes fazem uma comparação de custo equivalente antes de recusar. Rota inexistente sob `/api/partner` sem chave → 401 (o hook vale também para o not-found handler do plugin); com chave → `404 {"error":"not_found"}`.
5. **Validação**: `buyerEmail` e `cardNumber` precisam ser strings (número JSON → 422) e não são aparados (`" 4000…"` → 422). O e-mail é gravado como recebido. `invalid_card` do serviço nunca chega à rota (barrado antes); se chegasse, responderia 422.
6. **Exportados para teste/reuso**: `isValidApiKey(received, expected)` e `parsePurchaseBody(body)` em `src/partner/routes.ts`.
7. **README** ganhou a seção "API de parceiros" com a chave de desenvolvimento (XF-05 e o pré-requisito do contrato referem-se à "chave do README", que não estava documentada) e o uso de `scripts/burst.sh`.
8. **`scripts/burst.sh <eventId> [n=30]`**: usa `API` (padrão `http://localhost:${WEB_PORT:-3000}`), `KEY` e `CARD` (padrão final 0001) do ambiente; dispara com `xargs -P n` e imprime `uniq -c` dos status HTTP.
9. **`src/app.ts`**: além da linha de registro em "Rotas por feature", uma linha de `import` do plugin.
