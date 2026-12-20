# Catraca

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construído em modo agente com SDD (Spec-Driven Development): PRD → spec/plano/contrato por feature → implementação por agente → avaliação por agente independente → integração por PR.

## Como rodar

**Pré-requisitos:** Linux ou macOS com Docker (Compose v2), Git e bash/curl. Node.js **não** é necessário no host: build, app, banco e testes rodam em containers.

| Ação | Comando |
|---|---|
| Subir tudo (build, migrações, seed) | `./scripts/up.sh` |
| Derrubar tudo que a subida iniciou | `./scripts/down.sh` |
| Gates (typecheck + testes automatizados) | `./scripts/gates.sh` |

- `up.sh` funciona a partir de um clone limpo, sem nenhum outro passo, e termina quando o app está saudável (`docker compose up -d --build --wait`).
- `down.sh` para e remove os containers do app e dos gates. O volume do banco é mantido, então a próxima subida reaproveita os dados e roda a seed de novo sem erro. Para zerar o banco: `docker compose down -v`.
- `gates.sh` usa um Postgres efêmero próprio, num projeto Compose separado, e não interfere no app em execução.
- O modo padrão usa o **gateway simulado** (único modo existente), sem nenhuma chave de pagamento.

## Endereços

| | URL |
|---|---|
| Produto (`$WEB`) | http://localhost:3000 |
| API de parceiros (`$API`) | http://localhost:3000 (rotas em `/api/partner/...`) |

A porta pode ser trocada com `WEB_PORT=3100 ./scripts/up.sh`. Use o mesmo `WEB_PORT` no `down.sh`.

## Credenciais (fictícias, só para desenvolvimento local)

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `organizador.a@catraca.test` | `catraca123` |
| Organizador B | `organizador.b@catraca.test` | `catraca123` |
| Participante da seed | `participante@catraca.test` | `catraca123` |
| Chave de parceiro (`X-Api-Key`, `$KEY`) | `catraca-parceiro-dev` | — |

A chave pode ser trocada pela variável `PARTNER_API_KEY`.

### Exemplos da API de parceiros
```bash
KEY=catraca-parceiro-dev API=http://localhost:3000
curl -s -H "X-Api-Key: $KEY" $API/api/partner/events
curl -s -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"p@example.com","cardNumber":"4000000000000001"}' $API/api/partner/events/<eventId>/purchases
curl -s -H "X-Api-Key: $KEY" $API/api/partner/tickets/<ticketId>
./scripts/burst.sh <eventId> 30   # 30 compras simultâneas; imprime a contagem por status HTTP
```

### Cartões do gateway simulado
| Final | Resultado | Tempo de resposta |
|---|---|---|
| 0001 | aprovado | 2–4,5 s |
| 0002 | recusado | 2–4,5 s |
| 0003 | aprovado | 30–39 s |
| 0004 | recusado | 30–39 s |
| outro | recusado | 2–4,5 s |

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Porta de entrada dos agentes | [AGENTS.md](AGENTS.md) ([CLAUDE.md](CLAUDE.md) aponta para ele) |
| PRD: features, provides/consumes, grafo, waves, critérios (inclusive cross-feature), fora de escopo | [docs/prd.md](docs/prd.md) |
| Arquitetura e convenções compartilhadas | [docs/architecture.md](docs/architecture.md) |
| Protocolo e template de avaliação | [docs/evaluation.md](docs/evaluation.md) |
| Estado do projeto | [docs/state.json](docs/state.json) |
| Fluxo do avaliador rodado na `main` (clone limpo, passos 1–18) | [docs/flow-runs/](docs/flow-runs) |

| Feature | Pasta (spec, plano, contrato, relatórios) | PR | Wave |
|---|---|---|---|
| F01 Fundação: harness, contas e acesso | [docs/features/F01-fundacao](docs/features/F01-fundacao) | [#1](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/1) | W1 |
| F02 Eventos: gestão, publicação e vitrine | [docs/features/F02-eventos](docs/features/F02-eventos) | [#2](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/2) | W2 |
| F03 Compra, gateway e Meus ingressos | [docs/features/F03-compra](docs/features/F03-compra) | [#3](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/3) | W3 |
| F04 API de parceiros | [docs/features/F04-api-parceiros](docs/features/F04-api-parceiros) | [#5](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/5) | **W4 (paralela)** |
| F05 Check-in | [docs/features/F05-checkin](docs/features/F05-checkin) | [#6](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/6) | **W4 (paralela)** |
| F06 Cancelamento | [docs/features/F06-cancelamento](docs/features/F06-cancelamento) | [#4](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/4) | **W4 (paralela)** |
| F07 Painel | [docs/features/F07-painel](docs/features/F07-painel) | [#7](https://github.com/cafj-pub/mba-ia-desafio-modo-agente/pull/7) | **W4 (paralela)** |

Cada pasta de feature tem `spec.md`, `plan.md`, `contract.md` e `reports/eval-NN-AAAAMMDD.md`.

### Wave paralela (W4): PRs #4, #5, #6, #7
F04, F05, F06 e F07 foram implementadas **ao mesmo tempo** por quatro agentes, cada um em uma branch e worktree próprias (`feat/F04-api-parceiros`, `feat/F05-checkin`, `feat/F06-cancelamento`, `feat/F07-painel`), com porta e projeto Compose isolados. Horários dos commits de implementação (UTC, 2026-12-20):

| Branch | Primeiro commit | Último commit de implementação |
|---|---|---|
| F04 | 13:13:28 | 13:18:21 |
| F05 | 13:12:22 | 13:17:36 |
| F06 | 13:12:32 | 13:17:06 |
| F07 | 13:12:17 | 13:17:47 |

O primeiro commit de cada PR é anterior ao último commit de todos os outros. A integração foi feita na ordem em que as avaliações terminaram: #4 → #5 → #6 → #7. Cada PR seguinte trouxe a `main` para a própria branch e resolveu os conflitos:
- `src/app.ts`: registro de rotas, união das linhas.
- `test/f02-events.test.ts`: conflito semântico no teste das seções de extensão da página de gestão.

Os gates foram rodados de novo após cada integração.

## Decisões

### Stack e por quê
- **Node.js 22 + TypeScript + Fastify 5**, com HTML server-rendered (template literals com escape) e a API JSON no mesmo processo. É um único runtime, que sobe rápido e é fácil de testar com `app.inject`. Não há build de front-end nem SPA, e o brief não avalia design.
- **PostgreSQL 16** com SQL puro (`pg`), sem ORM. As garantias de concorrência (R07) e as transições atômicas (R11) ficam explícitas no SQL.
- **Vitest** contra um Postgres real e efêmero nos gates (187 testes).
- **Docker Compose** para tudo. A máquina do avaliador só precisa de Docker. Sessões ficam em tabela, e as senhas usam `scrypt` (sem dependência nativa).

### Como R07 (lotação sob concorrência) foi garantida
Toda escrita que mexe em vagas abre uma transação que começa travando a linha do evento com `SELECT … FROM events WHERE id = $1 FOR UPDATE`. Isso vale para compra (vitrine e API), edição de lotação e cancelamento. Dentro da trava, a compra conta as vagas ocupadas (`pending` + `confirmed`) e só insere o ingresso se `ocupadas < lotação`. Compras simultâneas do mesmo evento são, assim, serializadas pelo banco: duas compras nunca enxergam a mesma "última vaga". Eventos diferentes não se bloqueiam.

Não existe contador desnormalizado: as vagas são sempre derivadas dos ingressos, então nada pode dessincronizar.

**Prova:**
- Nos gates, três rodadas de 30 compras simultâneas, mais uma rodada via HTTP e duas pela API, cada uma num evento novo de lotação 5: sempre exatamente 5 sucessos.
- No ambiente real, os avaliadores rodaram o comando do passo 15 do brief e o `scripts/burst.sh` em vários eventos novos: sempre 5×202 e 25×409.

### Como a resposta assíncrona do gateway foi implementada
A compra cria, na mesma transação, o ingresso `pending` e uma linha em `payment_attempts`. Essa linha guarda a decisão do gateway simulado (pelo final do cartão) e o instante da resposta (`respond_at = agora + atraso`). A requisição responde na hora (303 na vitrine, 202 na API).

Um worker no próprio processo consulta a cada 250 ms as tentativas vencidas, com `FOR UPDATE SKIP LOCKED`, e aplica cada resposta numa transação curta:
```sql
UPDATE tickets SET status = 'confirmed'|'declined' WHERE id = $1 AND status = 'pending'
```
- **Resposta tardia não altera nada:** se o evento foi cancelado antes, o ingresso já é `cancelled`/`refunded`, e o `WHERE status = 'pending'` faz a resposta não ter efeito (R11).
- **Recusa libera a vaga** automaticamente, porque as vagas contam só `pending` + `confirmed` (R08).
- **Reinício do app:** como o estado fica no banco, as respostas pendentes sobrevivem.

Nos testes, `GATEWAY_DELAY_SCALE=0.01` encurta os atrasos. O modo padrão usa escala 1.

### Como a avaliação foi isolada do implementador
- **Implementação:** cada feature foi implementada por um subagente do Claude Code, numa worktree própria.
- **Avaliação:** cada feature foi avaliada por **outro subagente, criado do zero** (contexto vazio, sem acesso à conversa do implementador). Ele recebeu só o protocolo ([docs/evaluation.md](docs/evaluation.md)), o AGENTS.md, o PRD e a pasta da feature.
- **Execução:** o avaliador subiu o ambiente no modo padrão, exercitou cada item do `contract.md` por comando (curl, SQL, gates) e gravou um relatório **novo** com data, commit avaliado, ferramenta/modelo e veredito por item com evidência.
- **Imutabilidade:** os relatórios nunca são editados. Uma reavaliação geraria `eval-02`. `git log -- <relatório>` mostra um único commit por arquivo.
- **Integração:** depois do último merge, um avaliador novo rodou o Fluxo do avaliador completo contra a `main`, a partir de um clone limpo.
- **Orquestração:** a sessão principal escreveu PRD/specs/contratos, coordenou as waves e integrou os PRs, sem implementar nem avaliar features.
