# F02 — Contrato

## Pré-requisitos de ambiente
- F01 entregue; `./scripts/up.sh` rodando; `WEB=http://localhost:3000`.
- Cookies: `A` = organizador A, `B` = organizador B, `P` = participante da seed (login via `POST /login`, ver contrato F01).
- Datas: use `date` para gerar `startsAt` no mês seguinte (formato `AAAA-MM-DDTHH:MM`) e ontem.
- Para ocupar vagas sem F03: `docker compose exec -T db psql -U catraca -c "INSERT INTO tickets(...)"` (ou via testes automatizados).

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C02.1 | Como A, `POST /org/events` com `name, venue, startsAt (+1 mês), capacity=2, price=100,00` | 303 para `/org/events/evt_…`; página de gestão mostra o evento como rascunho |
| C02.2 | Como A, `POST /org/events` com `startsAt` = ontem | 422 com "A data de início precisa estar no futuro"; nenhum evento criado |
| C02.3 | Como A, criar com `capacity=0`, `capacity=1.5`, `price=0`, nome vazio | 422 com a mensagem correspondente |
| C02.4 | Deslogado, `GET /` com evento em rascunho | nome do evento ausente |
| C02.5 | Como A, `POST /org/events/:id/publish`; deslogado `GET /` | nome presente, preço `R$ 100,00` e vagas `2` |
| C02.6 | Editar evento publicado com data no passado | 422 "A data de início precisa estar no futuro" |
| C02.7 | Com 2 ingressos `pending`/`confirmed` no evento, editar `capacity=1` | 422 "A lotação não pode ser menor que as vagas ocupadas (2)"; lotação continua 2 |
| C02.8 | Editar `capacity=3, price=150,00` | 303; gestão mostra lotação 3 e `R$ 150,00`; `price_cents` dos ingressos existentes inalterado (`SELECT price_cents FROM tickets`) |
| C02.9 | Como A, `GET /org/events/:id` | 200 com formulário de edição e botão de publicar (rascunho) |
| C02.10 | Como B, `GET /org/events` | não lista eventos de A |
| C02.11 | Como B, `GET /org/events/<id de A>`, `POST …/edit`, `POST …/publish` | 404 "Evento não encontrado", corpo sem nome/números do evento; evento de A inalterado |
| C02.12 | Como P, `GET /org/events/<id de A>`; deslogado idem | 403 / 302 para login, sem dados do evento |
| C02.13 | Marcar evento como `cancelled` (SQL) e: `GET /` deslogado; `POST …/edit`; `POST …/publish`; `GET /org/events/:id` | fora da vitrine; edit/publish rejeitados (409/422) com mensagem; página de gestão sem formulário de edição e com "Evento cancelado" |
| C02.14 | `./scripts/gates.sh` | verde, com testes `f02-*` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F02-AC1 | C02.1, C02.2, C02.3, C02.6 |
| F02-AC2 | C02.4, C02.5 |
| F02-AC3 | C02.7, C02.8 |
| F02-AC4 | C02.8 |
| F02-AC5 | C02.1, C02.9 |
| F02-AC6 | C02.10, C02.11 |
| F02-AC7 | C02.13 |
| XF-01 | C02.1, C02.10, C02.11, C02.12 |
| (gates) | C02.14 |
