# F01 — Contrato

## Pré-requisitos de ambiente
- Docker com Compose v2, Git, bash, curl. Nada mais no host.
- Porta 3000 livre (ou `WEB_PORT` alternativo; nesse caso troque 3000 nos comandos).
- Variáveis: `WEB=http://localhost:3000`.

## Itens verificáveis

| ID | Verificação | Resultado esperado |
|---|---|---|
| C01.1 | Clone limpo em pasta vazia; `./scripts/up.sh`; `curl -s $WEB/healthz` | `{"ok":true}`; comando de subida termina com código 0 sem passo extra |
| C01.2 | `curl -s -c j -b j -o /dev/null -w '%{http_code} %{redirect_url}' -d 'email=organizador.a@catraca.test&password=catraca123' $WEB/login` (repita p/ organizador B e participante) | 303; organizadores → `/org/events`, participante → `/` |
| C01.3 | Login com senha errada | 401 e "E-mail ou senha inválidos" |
| C01.4 | `POST /signup` com nome/e-mail/senha novos → `GET /` com o cookie | 303; página mostra o nome do usuário e "Sair" |
| C01.5 | `POST /signup` com e-mail já existente (ex.: `participante@catraca.test`) | 409 com "E-mail já cadastrado" |
| C01.6 | `POST /logout` com cookie e depois `GET /my/tickets` ou `/org/events` | sessão encerrada: página volta a mostrar "Entrar" |
| C01.7 | `curl -s -o /dev/null -w '%{http_code} %{redirect_url}' $WEB/org/events` sem cookie | 302 para `/login?next=…` |
| C01.8 | `GET /org/events` com cookie do participante | 403, "Acesso restrito a organizadores" |
| C01.9 | `GET /org/events` com cookie do organizador A | 200, página "Meus eventos" |
| C01.10 | `./scripts/down.sh`; `curl $WEB/healthz`; `docker ps --filter label=com.docker.compose.project=<projeto>` | curl falha (conexão recusada); nenhum container do projeto |
| C01.11 | `./scripts/up.sh` de novo; login das contas da seed | sobe sem erro (seed reexecutada sem erro), logins funcionam |
| C01.12 | `./scripts/gates.sh; echo $?` | typecheck + vitest executados (lista de testes na saída) e código 0 |
| C01.13 | Ler `AGENTS.md` e `CLAUDE.md` | AGENTS.md tem comandos de subir/derrubar/gates, regras e mapa dos artefatos; CLAUDE.md aponta para AGENTS.md |
| C01.14 | `grep -ri 'GATEWAY\|PAYMENT' docker-compose.yml` e `.env*` | nenhuma chave de pagamento real exigida |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F01-AC1 | C01.1 |
| F01-AC2 | C01.10, C01.11 |
| F01-AC3 | C01.12 |
| F01-AC4 | C01.4, C01.5, C01.6 |
| F01-AC5 | C01.2, C01.3, C01.11 |
| F01-AC6 | C01.7, C01.8, C01.9 |
| F01-AC7 | C01.13, C01.14 |
