# F03 — Contrato

## Pré-requisitos de ambiente
- F01 e F02 entregues; `./scripts/up.sh` (modo padrão, `GATEWAY_DELAY_SCALE=1`); `WEB=http://localhost:3000`.
- Cookies `A` (organizador A) e `P2` (participante recém-criado via `/signup`) e `P3` (outro participante novo).
- Eventos criados e publicados por A pela UI de F02 (form `POST /org/events` + `POST /org/events/:id/publish`).

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C03.1 | Evento E (lotação 2, R$ 100,00) publicado; P2 `POST /events/E/purchase` com `cardNumber=4000000000000001`; medir tempo; `GET /my/tickets` imediatamente | 303 em < 1 s; ingresso aparece com status "pendente", nome do evento e código de 8 caracteres |
| C03.2 | Recarregar `/my/tickets` até 5 s depois | status "confirmado" |
| C03.3 | Compra com `cardNumber=123` e com 17 dígitos | 422 "O número do cartão deve ter 16 dígitos"; nenhum ingresso novo (`SELECT count(*) FROM tickets`) |
| C03.4 | Compra com final 0002 e com final 9999 | "pendente" e, em ≤ 5 s, "recusado" |
| C03.5 | Compra com final 0004: vagas na vitrine/página do evento enquanto pendente; após ~40 s | enquanto pendente a vaga conta como ocupada; após a recusa a vaga volta (vagas +1) |
| C03.6 | Compra com final 0003 | pendente por ≥ 30 s e "confirmado" em até 40 s |
| C03.7 | Com o evento lotado (2 pendentes/confirmados): `GET /events/E` e `GET /` como P2; e `POST /events/E/purchase` | página e vitrine exibem "Ingressos esgotados" (sem formulário); POST responde 409 com "Ingressos esgotados" e nenhum ingresso é criado |
| C03.8 | Gates: teste de concorrência (3 rodadas × 30 compras simultâneas, lotação 5) | exatamente 5 sucessos e 25 `sold_out` por rodada |
| C03.9 | P3 `GET /my/tickets` | não lista os ingressos de P2 |
| C03.10 | `SELECT code FROM tickets` — unicidade e formato | códigos únicos, `^[A-Z2-9]{8}$` |
| C03.11 | Teste automatizado: worker processa aprovação de ingresso cujo status foi mudado para `cancelled`/`refunded` | status não muda |
| C03.12 | Deslogado, `POST /events/E/purchase` e `GET /events/E` | 302 para `/login?next=…`; página mostra "Entre para comprar" |
| C03.13 | Evento em rascunho e evento cancelado (SQL): `GET /events/X` e `POST /events/X/purchase` como P2 | 404 "Evento não disponível", sem formulário de compra; nenhum ingresso criado |
| C03.14 | Evento de lotação 2 com 2 compras pendentes feitas pela vitrine (cartão final 0003); A edita a lotação para 1; depois para 3 | lotação 1 → 422 "A lotação não pode ser menor que as vagas ocupadas (2)"; lotação 3 → aceita |
| C03.15 | A muda preço de R$ 100,00 para R$ 150,00 entre duas compras | `price_cents` 10000 na primeira e 15000 na segunda |
| C03.16 | `./scripts/gates.sh` | verde, com testes `f03-*` |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F03-AC1 | C03.1 |
| F03-AC2 | C03.3 |
| F03-AC3 | C03.2, C03.4, C03.5, C03.6 |
| F03-AC4 | C03.5 |
| F03-AC5 | C03.7 |
| F03-AC6 | C03.8 |
| F03-AC7 | C03.1, C03.9, C03.10 |
| F03-AC8 | C03.11 |
| F03-AC9 | C03.12 |
| XF-02 | C03.1, C03.9 |
| XF-03 | C03.13 |
| XF-04 | C03.14, C03.15 |
| (gates) | C03.16 |
