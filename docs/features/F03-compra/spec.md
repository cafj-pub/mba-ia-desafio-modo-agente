# F03 — Compra na vitrine, gateway e Meus ingressos · Spec

PRD: F03-AC1..AC9, XF-02, XF-03, XF-04. Provides P03.1–P03.4. Consome P01.1, P01.4, P02.1, P02.3, P02.5.

## Decisões técnicas

### 1. Lotação sob concorrência (R07)
`purchaseTicket` roda numa transação que começa com `SELECT … FROM events WHERE id=$1 FOR UPDATE`. A trava de linha serializa todas as compras (e edições de lotação e cancelamentos, que travam a mesma linha) do mesmo evento; dentro dela contamos `occupiedSeats` e só inserimos se `occupied < capacity`. Como a contagem e o `INSERT` acontecem com a linha travada, duas compras nunca enxergam o mesmo "último lugar". Compras de eventos diferentes não se bloqueiam. Prova: teste com 30 compras em paralelo (pool com ≥ 10 conexões) em eventos novos, repetido em várias rodadas, esperando exatamente `capacity` sucessos.

### 2. Serviço de compra (`src/purchases/service.ts`)
```
purchaseTicket(db, { eventId, cardNumber, buyerEmail, userId?, channel })
  1. cardNumber !~ /^\d{16}$/            → { ok:false, error:'invalid_card' }   (nada é criado)
  2. BEGIN; SELECT … FOR UPDATE
  3. evento inexistente ou status ≠ 'published' → ROLLBACK, 'event_not_available'
  4. occupiedSeats(client) >= capacity    → ROLLBACK, 'sold_out'
  5. INSERT tickets(status 'pending', price_cents = events.price_cents, code = newTicketCode(), channel, user_id, buyer_email)
     (colisão de code → nova tentativa com SAVEPOINT, até 5)
  6. INSERT payment_attempts(ticket_id, approve, respond_at = now() + delayMs)   ← decisão do gateway simulado
  7. COMMIT → { ok:true, ticket }
```
A resposta volta imediatamente (o gateway "responde" depois, via worker). O número do cartão **não é armazenado**.

### 3. Gateway simulado (`src/purchases/gateway.ts`)
`simulateGateway(cardNumber, scale, rand=Math.random)` → `{ approve, delayMs }` pelo final do cartão:

| Final | approve | delay (ms, antes da escala) |
|---|---|---|
| 0001 | true | 2000–4500 |
| 0002 | false | 2000–4500 |
| 0003 | true | 30000–39000 |
| 0004 | false | 30000–39000 |
| outro | false | 2000–4500 |

As faixas ficam dentro das do brief (2–5 s, 30–40 s) com margem para o intervalo do worker. `delayMs = round(rand na faixa × GATEWAY_DELAY_SCALE)`; padrão `1` (modo do avaliador).

### 4. Resposta assíncrona (`src/purchases/worker.ts`)
`startGatewayWorker(db, { pollMs })`: a cada `pollMs` (padrão 250 ms), numa transação:
```sql
SELECT id, ticket_id, approve FROM payment_attempts
 WHERE processed_at IS NULL AND respond_at <= now()
 ORDER BY respond_at FOR UPDATE SKIP LOCKED LIMIT 100;
UPDATE tickets SET status = CASE WHEN $approve THEN 'confirmed' ELSE 'declined' END, updated_at = now()
 WHERE id = $ticket AND status = 'pending';          -- R11: resposta tardia não muda cancelado/estornado
UPDATE payment_attempts SET processed_at = now() WHERE id = $id;
```
Persistido no banco: sobrevive a reinício do app. Recusa libera a vaga automaticamente (vagas = pending + confirmed). Iniciado em `server.ts`; `stop()` no shutdown. Erros são logados e o laço continua.

### 5. Consulta (`src/purchases/service.ts`)
`getTicketById(db, id)`, `getTicketByCode(db, code)` (código normalizado `trim().toUpperCase()`), `listUserTickets(db, userId)` (join events, ordem `created_at desc`), `STATUS_LABEL = { pending:'pendente', confirmed:'confirmado', declined:'recusado', cancelled:'cancelado', refunded:'estornado' }`.

### 6. Páginas (`src/purchases/routes.ts`)
- `GET /events/:id`: usa `getPublicEvent`; indisponível (rascunho/cancelado/inexistente) → 404 "Evento não disponível". Mostra nome, data, local, preço, vagas. Vagas = 0 → texto **"Ingressos esgotados"** no lugar do formulário. Visitante → link "Entre para comprar" (`/login?next=/events/:id`). Participante → form `cardNumber` + botão "Comprar". Organizador → sem formulário.
- `POST /events/:id/purchase` (`requireParticipant`; visitante → 302 login): `buyerEmail` = e-mail do usuário, `channel='web'`. Resultados: ok → 303 `/my/tickets`; `invalid_card` → 422 "O número do cartão deve ter 16 dígitos"; `sold_out` → 409 com a página do evento e **"Ingressos esgotados"**; `event_not_available` → 404 "Evento não disponível".
- `GET /my/tickets` (`requireParticipant`): título "Meus ingressos"; tabela Evento | Data | Status (rótulo) | Código; vazio → "Você ainda não tem ingressos".

### 7. Testes
`test/f03-purchase.test.ts` e `test/f03-concurrency.test.ts` com `GATEWAY_DELAY_SCALE=0.01` e worker iniciado no teste. Concorrência: 3 rodadas de 30 compras `Promise.all` em eventos novos de lotação 5 → exatamente 5 ok e 25 `sold_out`, e `count(*)` de ocupados = 5.
