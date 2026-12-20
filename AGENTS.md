# AGENTS.md — porta de entrada dos agentes

Você está no repositório da **Catraca**, venda de ingressos para eventos pequenos. Leia este arquivo inteiro antes de mexer em qualquer coisa.

## Comandos (rodam a partir da raiz; só exigem Docker)

| Ação | Comando | Observações |
|---|---|---|
| Subir tudo (build + migrações + seed) | `./scripts/up.sh` | produto em `http://localhost:${WEB_PORT:-3000}` |
| Derrubar tudo | `./scripts/down.sh` | para os containers do app e dos gates; mantém o volume do banco |
| Gates (typecheck + testes) | `./scripts/gates.sh` | Postgres efêmero próprio; não interfere no app em execução |
| Logs | `docker compose logs -f app` | |

Node **não** é necessário no host. Para instalar/atualizar dependências sem Node local:
`docker run --rm -v "$PWD":/app -w /app node:22-alpine npm install <pacote>` (atualiza `package-lock.json`).

Em worktrees paralelas, use porta e nome de projeto distintos para não colidir:
`WEB_PORT=3101 COMPOSE_PROJECT_NAME=catraca-f04 ./scripts/up.sh` (e o mesmo prefixo no `down.sh`).

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| PRD (features, dependências, waves, critérios, fora de escopo) | `docs/prd.md` |
| Arquitetura e convenções compartilhadas | `docs/architecture.md` |
| Feature N: spec, plano, contrato | `docs/features/FNN-*/spec.md`, `plan.md`, `contract.md` |
| Feature N: relatórios de avaliação | `docs/features/FNN-*/reports/` |
| Protocolo e template de avaliação | `docs/evaluation.md` |
| Estado do projeto | `docs/state.json` |
| Execuções do Fluxo do avaliador na `main` | `docs/flow-runs/` |
| Código | `src/` (um diretório por domínio) |
| Testes | `test/` |
| Seed | `src/seed.ts` (roda em toda subida) |

## Regras do projeto

1. **Spec primeiro.** Implemente só o que a spec e o contrato da feature dizem. Mudou uma decisão? Atualize a spec no mesmo PR.
2. **Regras do brief (R01–R13) valem quando as features se encontram.** Antes de dar algo por pronto, rode os gates e os itens do contrato que envolvem outras features.
3. **Lotação (R07) só se garante no banco:** toda escrita que mexe em vagas (compra, edição de lotação, cancelamento) trava a linha do evento com `SELECT … FOR UPDATE` na mesma transação. Nunca conte vagas fora da transação para decidir.
4. **Resposta do gateway só altera ingresso `pending`** (`UPDATE … WHERE status = 'pending'`).
5. **Status de ingresso** na API: `pending|confirmed|declined|cancelled|refunded`; na UI: pendente, confirmado, recusado, cancelado, estornado. Check-in é `checked_in_at`, não status.
6. **Mensagens fixas do brief** (copie exatamente): `Ingressos esgotados`, `Ingresso inválido para este evento`, `Evento cancelado`, `Ingresso não confirmado`, `Ingresso já utilizado`, `Entrada liberada`.
7. **Acesso (R13):** toda rota `/org/events/:id…` carrega o evento com `getOwnedEvent`; evento de outro organizador responde 404 sem dados.
8. **Gateway simulado é o único modo.** `GATEWAY_DELAY_SCALE` (padrão `1`) só pode ser reduzido em testes.
9. **Testes:** todo critério de aceite da feature tem pelo menos um teste em `test/`. Gates verdes são pré-requisito de PR.
10. **Quem implementa não avalia.** A avaliação é feita por um agente novo, de contexto vazio, contra `contract.md`. Relatórios em `reports/` **nunca são editados** depois de commitados; uma reavaliação gera arquivo novo.
11. **Estado:** ao concluir/avaliar, atualize `docs/state.json` (status e caminho do relatório mais recente).
12. **Git:** uma branch por feature (`feat/FNN-slug`), commits pequenos e frequentes, integração por PR com merge commit (sem squash). Nunca commite segredos reais; a chave de parceiro e as senhas da seed são fictícias e de desenvolvimento.

## Processo de entrega (ciclo por feature)
1. Implementador lê `AGENTS.md`, `docs/prd.md`, `docs/architecture.md` e a pasta da feature.
2. Implementa seguindo `plan.md`, com testes; roda `./scripts/gates.sh`.
3. Avaliador (agente novo) sobe o ambiente, exercita cada item do `contract.md` e grava `reports/eval-NN-AAAAMMDD.md`.
4. Item reprovado → correção → nova avaliação (novo arquivo) até aprovar tudo.
5. Atualiza `docs/state.json`, abre PR, merge na `main`.
