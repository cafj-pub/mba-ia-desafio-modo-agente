# F04 — Contrato

## Pré-requisitos de ambiente
- F01–F03 entregues; `./scripts/up.sh` no modo padrão.
- `API=http://localhost:3000`, `KEY=catraca-parceiro-dev` (chave do README).
- Eventos criados/publicados pelo organizador A da seed pela UI (`POST /org/events`, `POST /org/events/:id/publish`).

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C04.1 | A cria E1 (lotação 2, R$ 100,00) em rascunho; `curl -s -H "X-Api-Key: $KEY" $API/api/partner/events` | 200, array JSON sem E1 |
| C04.2 | `POST /api/partner/events/E1/purchases` válido com E1 em rascunho | 404 `{"error":"event_not_available"}` |
| C04.3 | Publicar E1; listar | E1 presente com `id`, `name`, `startsAt` (ISO com offset), `priceCents: 10000`, `availableSeats: 2`; ids são strings |
| C04.4 | `POST …/E1/purchases` `{"buyerEmail":"t2@example.com","cardNumber":"4000000000000004"}` | 202 `{"ticketId":"…","code":"…","status":"pending"}`; listagem mostra `availableSeats` 1 |
| C04.5 | `GET /api/partner/tickets/$T` | 200 com exatamente `ticketId, code, eventId, status, checkedIn` (`checkedIn:false`) |
| C04.6 | Lotar E1 (segunda compra 0001) e comprar de novo | 409 `{"error":"sold_out"}`; a vitrine (`GET /` e `/events/E1`) exibe "Ingressos esgotados" |
| C04.7 | Após ~40 s da compra 0004 | ticket `declined`; `availableSeats` volta a 1 |
| C04.8 | Compra 0001 e consulta em ≤ 5 s | `confirmed` |
| C04.9 | Erros: `cardNumber:"123"`; sem `buyerEmail`; `buyerEmail:"x"`; JSON malformado; corpo inválido em evento inexistente | todos 422 `{"error":"invalid_request"}` |
| C04.10 | Compra válida em `evt_naoexiste` e em evento cancelado (SQL) | 404 `{"error":"event_not_available"}` |
| C04.11 | `GET /api/partner/tickets/tkt_naoexiste` | 404 `{"error":"ticket_not_found"}` |
| C04.12 | As 3 rotas sem header e com `X-Api-Key: errada` (inclusive compra com corpo inválido) | 401 `{"error":"unauthorized"}` |
| C04.13 | Duas rodadas: evento novo lotação 5 publicado → `./scripts/burst.sh <id> 30` (ou o comando do passo 15 do brief) | por rodada: exatamente `5 202` e `25 409` |
| C04.14 | Participante compra na vitrine; `GET /api/partner/tickets/<id do ingresso da vitrine>` (id via `SELECT id FROM tickets WHERE channel='web'`) | 200 com o status desse ingresso |
| C04.15 | `./scripts/gates.sh` | verde, com testes `f04-*` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F04-AC1 | C04.1, C04.3 |
| F04-AC2 | C04.4 |
| F04-AC3 | C04.2, C04.6, C04.9, C04.10 |
| F04-AC4 | C04.5, C04.11 |
| F04-AC5 | C04.12 |
| F04-AC6 | C04.13 |
| XF-05 | C04.3, C04.4 (chave do README, evento do organizador A da seed, ambiente do harness) |
| XF-06 | C04.1, C04.2, C04.3 |
| XF-07 | C04.4, C04.6, C04.7, C04.8 |
| XF-08 | C04.14 |
| (gates) | C04.15 |
