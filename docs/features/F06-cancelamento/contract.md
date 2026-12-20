# F06 — Contrato

## Pré-requisitos de ambiente
- F01–F03 entregues (F04 opcional para os passos via API); `./scripts/up.sh` no modo padrão; `WEB=http://localhost:3000`.
- Cookies `A`, `B`, `P2` (participante novo). Evento E3 de A publicado (lotação 5, R$ 50,00).
- Compras em E3: `T5` com cartão final 0003 (fica pendente ~30–39 s) e `T6` com final 0001 (confirmado em ≤ 5 s), pela vitrine (ou pela API se F04 existir). Status via `GET /my/tickets` ou `SELECT id,status FROM tickets` ou `GET /api/partner/tickets/:id`.

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C06.1 | Página de gestão de E3 publicado | botão "Cancelar evento" |
| C06.2 | B `POST /org/events/E3/cancel` | 404 "Evento não encontrado"; E3 continua publicado |
| C06.3 | Evento em rascunho: A `POST …/cancel` | 409 "Só eventos publicados podem ser cancelados"; continua rascunho |
| C06.4 | T6 confirmado e T5 ainda pendente (< 30 s): A `POST /org/events/E3/cancel` | 303; em ≤ 10 s (na prática, imediato) T6 `refunded`/"estornado" e T5 `cancelled`/"cancelado" |
| C06.5 | Ingresso recusado (final 0002) existente em E3 antes do cancelamento | continua `declined` |
| C06.6 | Esperar 45 s desde a compra de T5 | T5 continua `cancelled` (resposta tardia ignorada); `payment_attempts` de T5 processado |
| C06.7 | Deslogado `GET /`; `GET /api/partner/events` (se F04) | E3 ausente |
| C06.8 | Compra de E3 pela vitrine (`POST /events/E3/purchase`) e pela API (se F04) | 404 "Evento não disponível" / 404 `event_not_available` |
| C06.9 | `GET /org/events/E3`; `POST …/edit`; `POST …/publish`; `POST …/cancel` de novo | sem formulário de edição e com "Evento cancelado"; edit/publish rejeitados; cancelar de novo → 409 "Evento já cancelado" |
| C06.10 | Vagas disponíveis de E3 (`availableSeats` via `getPublicEvent`/painel se F07, ou teste automatizado) | 0 |
| C06.11 | `./scripts/gates.sh` | verde, com testes `f06-*` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F06-AC1 | C06.1, C06.3, C06.4 |
| F06-AC2 | C06.9 |
| F06-AC3 | C06.4, C06.5 |
| F06-AC4 | C06.7, C06.10 |
| XF-12 | C06.2 |
| XF-13 | C06.7, C06.9 |
| XF-14 | C06.4, C06.6, C06.8 |
| (gates) | C06.11 |
