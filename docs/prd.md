# PRD — Catraca (MVP)

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). Este PRD transforma o brief da fundadora (regras R01–R13) em features rastreáveis, com dependências, waves e critérios de aceite — inclusive os que atravessam features.

## 1. Atores

| Ator | Como entra | O que faz |
|---|---|---|
| Visitante | sem login | vê a vitrine |
| Participante | cria conta (nome, e-mail, senha) | entra, sai, compra, vê "Meus ingressos" |
| Organizador | conta vem da seed | cria e opera os próprios eventos |
| Parceiro | `X-Api-Key` | lista eventos, compra e consulta ingressos pela API |

## 2. Glossário de status do ingresso

| Rótulo (UI) | Valor (API) | Quando |
|---|---|---|
| pendente | `pending` | compra criada, aguardando gateway |
| confirmado | `confirmed` | gateway aprovou |
| recusado | `declined` | gateway recusou |
| cancelado | `cancelled` | estava pendente quando o evento foi cancelado |
| estornado | `refunded` | estava confirmado quando o evento foi cancelado |

Check-in não é status: é o campo `checkedIn` (coluna `checked_in_at`).

## 3. Features

| ID | Feature | Regras principais | Wave |
|---|---|---|---|
| F01 | Fundação: harness, contas e acesso | R13 (área de organizador) | W1 |
| F02 | Eventos: gestão, publicação e vitrine | R01, R02, R03, R04, R13 | W2 |
| F03 | Compra na vitrine, gateway e Meus ingressos | R05, R06, R07, R08, R09 | W3 |
| F04 | API de parceiros | R02, R05, R06, R07 | W4 |
| F05 | Check-in | R10 | W4 |
| F06 | Cancelamento de evento | R11 | W4 |
| F07 | Painel do evento | R12 | W4 |

### F01 — Fundação: harness, contas e acesso
**Provides**
- `P01.1` Plataforma: servidor HTTP (Fastify), pool Postgres, migrações automáticas, layout HTML (`src/lib/html.ts`).
- `P01.2` Harness: `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`, Docker Compose, AGENTS.md.
- `P01.3` Seed idempotente: organizador A, organizador B, participante.
- `P01.4` Sessão: cadastro/login/logout, `request.user` e a guarda `requireOrganizer` (visitante → login; participante → 403).

**Consumes**: nada.

### F02 — Eventos: gestão, publicação e vitrine
**Provides**
- `P02.1` Tabelas `events` e `tickets` (esquema compartilhado; F02 só lê `tickets`).
- `P02.2` Serviço de eventos: criar, editar (data futura, lotação ≥ ocupadas, preço vigente), publicar; bloqueio de edição/publicação de evento cancelado.
- `P02.3` Módulo de vagas `src/events/seats.ts` (R05): `occupiedSeats`, `availableSeats`.
- `P02.4` `getOwnedEvent(db, organizerId, eventId)` e a página de gestão `/org/events/:id` com pontos de extensão (seções de check-in, painel e cancelamento).
- `P02.5` `listPublicEvents(db)` e a vitrine `/` (só publicado e não cancelado).

**Consumes**: `P01.1`, `P01.3`, `P01.4`.

### F03 — Compra na vitrine, gateway e Meus ingressos
**Provides**
- `P03.1` `purchaseTicket(db, input)`: valida cartão, trava o evento, cria ingresso pendente com preço vigente e código único; erros `event_not_available` e `sold_out`.
- `P03.2` Gateway simulado + worker assíncrono (finais 0001–0004), com atualização condicional (só muda ingresso `pending`).
- `P03.3` `getTicketById`, `getTicketByCode` e rótulos de status.
- `P03.4` Página do evento `/events/:id` (comprar / "Ingressos esgotados") e "Meus ingressos" `/my/tickets`.

**Consumes**: `P01.1`, `P01.4`, `P02.1`, `P02.3`, `P02.5`.

### F04 — API de parceiros
**Provides**: `GET /api/partner/events`, `POST /api/partner/events/:id/purchases`, `GET /api/partner/tickets/:id`, autenticadas por `X-Api-Key`.
**Consumes**: `P01.1` (chave configurada e servidor), `P02.5`, `P02.3`, `P03.1`, `P03.2`, `P03.3`.

### F05 — Check-in
**Provides**: seção e rota de check-in na página de gestão (`POST /org/events/:id/checkin`), com as mensagens de R10 e marcação atômica de `checked_in_at`.
**Consumes**: `P01.4`, `P02.4`, `P03.3`.

### F06 — Cancelamento de evento
**Provides**: `POST /org/events/:id/cancel`; transição irreversível do evento e, na mesma transação, `confirmed → refunded` e `pending → cancelled`.
**Consumes**: `P01.4`, `P02.2`, `P02.4`, `P02.5`, `P03.1`, `P03.2`.

### F07 — Painel do evento
**Provides**: seção do painel na página de gestão (Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados).
**Consumes**: `P01.4`, `P02.3`, `P02.4`, `P03.1`.

## 4. Grafo de dependências

```mermaid
graph LR
  F01 --> F02
  F01 --> F03
  F02 --> F03
  F01 --> F04
  F02 --> F04
  F03 --> F04
  F01 --> F05
  F02 --> F05
  F03 --> F05
  F01 --> F06
  F02 --> F06
  F03 --> F06
  F01 --> F07
  F02 --> F07
  F03 --> F07
```
(seta = "é consumido por")

Arestas (consumidor ← provedor), cada uma com critério cross-feature na seção 6:

| Aresta | Critério cross-feature |
|---|---|
| F02 ← F01 | XF-01 |
| F03 ← F01 | XF-02 |
| F03 ← F02 | XF-03, XF-04 |
| F04 ← F01 | XF-05 |
| F04 ← F02 | XF-06 |
| F04 ← F03 | XF-07, XF-08 |
| F05 ← F01 | XF-09 |
| F05 ← F02 | XF-10 |
| F05 ← F03 | XF-11 |
| F06 ← F01 | XF-12 |
| F06 ← F02 | XF-13 |
| F06 ← F03 | XF-14 |
| F07 ← F01 | XF-15 |
| F07 ← F02 | XF-16 |
| F07 ← F03 | XF-17 |

## 5. Waves

| Wave | Features | Modo |
|---|---|---|
| W1 | F01 | sequencial |
| W2 | F02 | sequencial |
| W3 | F03 | sequencial |
| W4 | F04, F05, F06, F07 | **paralela** — uma branch/worktree por feature, integradas por PR |

W4 é paralelizável porque as quatro features só consomem F01–F03. Os pontos de contato (registro de rotas em `src/app.ts`, seções da página de gestão) foram isolados por F02 em arquivos próprios por feature para reduzir conflitos.

## 6. Critérios de aceite

### F01
- **F01-AC1** Em clone limpo, `./scripts/up.sh` deixa o produto em `http://localhost:3000` com a seed carregada, sem outro passo.
- **F01-AC2** `./scripts/down.sh` encerra tudo que a subida iniciou (porta 3000 não responde, nenhum container do projeto rodando); subir de novo funciona, inclusive a seed.
- **F01-AC3** `./scripts/gates.sh` roda typecheck e testes automatizados e termina com código 0.
- **F01-AC4** Participante cria conta (nome, e-mail, senha), sai e entra de novo; e-mail duplicado é rejeitado.
- **F01-AC5** As contas da seed (organizador A, organizador B, participante) entram com as credenciais do README; a seed roda de novo sem erro.
- **F01-AC6 (R13)** Visitante que acessa `/org/...` é levado ao login; participante recebe 403 — nenhum dos dois vê a área de organizador.
- **F01-AC7** AGENTS.md na raiz traz os comandos, regras e o mapa dos artefatos; CLAUDE.md aponta para ele.

### F02
- **F02-AC1 (R01)** Criar evento exige nome, data/hora de início, local, lotação inteira ≥ 1 e preço > 0; data no passado é rejeitada ao criar e ao editar.
- **F02-AC2 (R02)** Evento nasce rascunho; rascunho não aparece na vitrine; após publicar, aparece.
- **F02-AC3 (R03)** Aumentar a lotação é aceito; reduzir abaixo das vagas ocupadas (pendentes + confirmados) é rejeitado.
- **F02-AC4 (R03)** Mudar o preço altera o preço vigente do evento e não altera o `price_cents` de ingressos já existentes.
- **F02-AC5 (R04)** Cada evento tem página de gestão em `/org/events/{id}` com edição e publicação.
- **F02-AC6 (R13)** A lista `/org/events` mostra só os eventos do organizador logado; acessar a página de gestão (ou POST de edição/publicação) de evento de outro organizador responde 404 sem nenhum dado do evento.
- **F02-AC7 (R11, parte de F02)** Evento com status `cancelled` não aparece na vitrine, e edição e publicação dele são rejeitadas.

### F03
- **F03-AC1 (R06)** Participante logado compra na página do evento com cartão de 16 dígitos; o ingresso nasce `pending` e a resposta não espera o gateway.
- **F03-AC2** Cartão sem exatamente 16 dígitos é rejeitado antes de criar ingresso.
- **F03-AC3 (R08)** Final 0001 → `confirmed` (2–5 s no modo padrão); 0002 e outros finais → `declined` (2–5 s); 0003 → `confirmed` e 0004 → `declined` (30–40 s).
- **F03-AC4 (R05, R08)** Ingresso pendente ocupa vaga; ao ser recusado, a vaga é liberada.
- **F03-AC5 (R07)** Sem vaga, a página do evento exibe "Ingressos esgotados" no lugar da compra, e uma tentativa de compra resulta em "Ingressos esgotados".
- **F03-AC6 (R07)** 30 compras simultâneas em evento de lotação 5 criam exatamente 5 ingressos (repetido em eventos novos).
- **F03-AC7 (R09)** Cada ingresso tem código único de 8 caracteres; "Meus ingressos" lista evento, rótulo do status e código dos ingressos do participante, e só os dele.
- **F03-AC8 (R11, parte de F03)** Resposta do gateway só altera ingresso que ainda está `pending`.
- **F03-AC9** Visitante que tenta comprar é levado ao login.

### F04
- **F04-AC1 (R02, R05)** `GET /api/partner/events` lista só eventos publicados e não cancelados com `id`, `name`, `startsAt`, `priceCents`, `availableSeats`.
- **F04-AC2 (R06)** `POST /api/partner/events/{id}/purchases` válido responde 202 `{ticketId, code, status:"pending"}`.
- **F04-AC3** Ordem de erros da compra: 422 `invalid_request` (corpo inválido, e-mail mal formado, cartão ≠ 16 dígitos) → 404 `event_not_available` (inexistente, rascunho, cancelado) → 409 `sold_out`.
- **F04-AC4** `GET /api/partner/tickets/{id}` responde 200 `{ticketId, code, eventId, status, checkedIn}`; inexistente → 404 `ticket_not_found`.
- **F04-AC5** Sem `X-Api-Key` ou com chave errada, as três rotas respondem 401 `{"error":"unauthorized"}` (antes de qualquer outra validação).
- **F04-AC6 (R07)** Duas rodadas de 30 compras simultâneas pela API, cada uma em evento novo com lotação 5: exatamente 5 × 202 e 25 × 409.

### F05
- **F05-AC1 (R10)** Código inexistente ou de outro evento → "Ingresso inválido para este evento".
- **F05-AC2 (R10)** Evento cancelado → "Evento cancelado" (no lugar do campo, ou como resposta).
- **F05-AC3 (R10)** Ingresso não `confirmed` → "Ingresso não confirmado".
- **F05-AC4 (R10)** Segundo check-in do mesmo ingresso → "Ingresso já utilizado".
- **F05-AC5 (R10)** Ingresso confirmado do evento, sem check-in → "Entrada liberada" e `checked_in_at` preenchido.
- **F05-AC6 (R10)** A ordem da lista de R10 é respeitada: código de outro evento → inválido mesmo com este evento cancelado; em evento cancelado, ingresso pendente ou já utilizado → "Evento cancelado"; ingresso estornado/recusado já com check-in → "Ingresso não confirmado" antes de "já utilizado".

### F06
- **F06-AC1 (R11)** Organizador cancela evento publicado pela página de gestão; rascunho ou já cancelado não pode ser cancelado.
- **F06-AC2 (R11)** O cancelamento é irreversível: evento cancelado não pode ser editado nem republicado, e a página de gestão não oferece edição.
- **F06-AC3 (R11)** Em até 10 s (na prática, na mesma transação) confirmados → `refunded` e pendentes → `cancelled`; recusados não mudam.
- **F06-AC4 (R11, R05)** Evento cancelado tem 0 vagas disponíveis e sai da vitrine.

### F07
- **F07-AC1 (R12)** O painel mostra Confirmados (inclui check-in feitos), Pendentes, Check-ins (confirmados com check-in), Vagas disponíveis (R05), Receita e Estornados.
- **F07-AC2 (R12, R03)** Receita = soma de `price_cents` dos confirmados, com o preço vigente em cada compra, formatada em reais (ex.: "R$ 350,00").
- **F07-AC3 (R12, R05)** Em evento cancelado, Vagas disponíveis = 0 e Receita conta só confirmados (estornados ficam em Estornados).

### Critérios cross-feature
- **XF-01 (F02←F01, R13)** O organizador A da seed, logado pela sessão de F01, cria um evento e o vê em `/org/events`; o organizador B (seed) não vê o evento e recebe 404 sem dados na página de gestão dele; participante recebe 403 e visitante vai ao login.
- **XF-02 (F03←F01)** Um participante recém-criado pelo cadastro de F01 compra na vitrine e vê o ingresso em "Meus ingressos"; outro participante não vê esse ingresso.
- **XF-03 (F03←F02, R02, R06)** Só evento publicado (F02) aceita compra na vitrine; rascunho e cancelado não oferecem compra.
- **XF-04 (F03←F02, R03, R05)** Com ingressos pendentes criados por F03, a redução de lotação de F02 abaixo das vagas ocupadas é rejeitada; a mudança de preço de F02 vale só para compras de F03 feitas depois dela.
- **XF-05 (F04←F01)** Com o produto subido pelo harness de F01, a chave de parceiro documentada no README é aceita, e compra pela API em evento do organizador A da seed responde 202.
- **XF-06 (F04←F02, R02)** Evento em rascunho (F02) fica fora de `GET /api/partner/events` e a compra dele responde 404; ao publicar, aparece com `availableSeats` = lotação e `priceCents` do preço.
- **XF-07 (F04←F03, R05, R07, R08)** Compra pela API usa o mesmo serviço de F03: ocupa vaga (availableSeats cai), recusa do gateway libera a vaga, e a vitrine passa a exibir "Ingressos esgotados" quando a API esgota o evento.
- **XF-08 (F04←F03, R09)** `GET /api/partner/tickets/{id}` consulta ingressos de qualquer canal, inclusive um comprado na vitrine.
- **XF-09 (F05←F01, R13)** Participante logado que envia POST de check-in para evento de A recebe 403; organizador B recebe 404; nenhum check-in é registrado.
- **XF-10 (F05←F02, R04, R13)** O check-in acontece na página de gestão do evento (F02) e só aceita códigos do próprio evento: código de evento de outro organizador → "Ingresso inválido para este evento".
- **XF-11 (F05←F03, R08, R09, R10)** Ingressos comprados por F03 (vitrine e API): confirmado → "Entrada liberada"; recusado/pendente → "Ingresso não confirmado".
- **XF-12 (F06←F01, R13)** Organizador B que envia POST de cancelamento para evento de A recebe 404 e o evento continua publicado.
- **XF-13 (F06←F02, R02, R11)** Após cancelar, o evento sai da vitrine e de `listPublicEvents`, e as rotas de edição/publicação de F02 o rejeitam.
- **XF-14 (F06←F03, R08, R11)** Pendentes de F03 viram `cancelled` e confirmados viram `refunded`; uma resposta posterior do gateway (ex.: cartão final 0003) não altera o status; compra de F03 em evento cancelado é recusada com `event_not_available`.
- **XF-15 (F07←F01, R13)** Organizador B não vê números do painel de evento de A, nem pelo endereço direto.
- **XF-16 (F07←F02, R03, R05)** Vagas disponíveis do painel acompanham a lotação editada em F02 (aumentar lotação aumenta vagas).
- **XF-17 (F07←F03, R03, R12)** Com compras de F03 a preços diferentes (preço alterado entre elas), a Receita do painel soma o preço de cada compra; pendentes contam em Pendentes e recusados não contam em nada.

### Cobertura das regras

| Regra | Critérios |
|---|---|
| R01 | F02-AC1 |
| R02 | F02-AC2, F04-AC1, XF-03, XF-06, XF-13 |
| R03 | F02-AC3, F02-AC4, XF-04, F07-AC2, XF-16, XF-17 |
| R04 | F02-AC5, XF-10 |
| R05 | F03-AC4, F04-AC1, F06-AC4, F07-AC3, XF-04, XF-07, XF-16 |
| R06 | F03-AC1, F04-AC2, XF-03 |
| R07 | F03-AC5, F03-AC6, F04-AC6, XF-07 |
| R08 | F03-AC3, F03-AC4, XF-07, XF-11, XF-14 |
| R09 | F03-AC7, XF-08, XF-11 |
| R10 | F05-AC1..AC6, XF-11 |
| R11 | F02-AC7, F03-AC8, F06-AC1..AC4, XF-13, XF-14 |
| R12 | F07-AC1..AC3, XF-17 |
| R13 | F01-AC6, F02-AC6, XF-01, XF-09, XF-12, XF-15 |

## 7. Fora de escopo
- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações (o gateway é sempre o simulado).
- App mobile e qualidade visual (HTML server-rendered simples).
- Cadastro de organizador pelo produto (só seed).
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (recarregar a página basta).
- Fuso horário configurável: o produto usa horário de Brasília (UTC−03:00) fixo.
- Recuperação de senha, edição de perfil, paginação.
