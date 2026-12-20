# F01 — Fundação: harness, contas e acesso · Spec

PRD: F01-AC1..AC7. Provides P01.1–P01.4. Leia antes `docs/architecture.md`.

## Decisões técnicas
1. **Projeto Node/TS**: `package.json` (`type: module`), scripts `build` (`tsc -p tsconfig.json`), `start` (`node dist/server.js`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `gates` (`npm run typecheck && npm run test`). TS `strict`, `module/moduleResolution: NodeNext`, `target ES2022`, `outDir dist`, `rootDir .` incluindo `src` (tests via vitest, sem build). Dependências: `fastify@5`, `@fastify/formbody`, `@fastify/cookie`, `pg`; dev: `typescript`, `vitest`, `@types/node`, `@types/pg`.
2. **Dockerfile** multi-stage em `node:22-alpine`: `deps` (npm ci) → `build` (tsc) → `runtime` (npm ci --omit=dev + dist + migrations). Stage `test` = deps + código-fonte, comando `npm run gates`.
3. **docker-compose.yml**:
   - `db`: `postgres:16-alpine`, user/senha/db `catraca`, volume nomeado `dbdata`, healthcheck `pg_isready`, **sem porta publicada**.
   - `app`: build target `runtime`, `ports: "${WEB_PORT:-3000}:3000"`, env do `docs/architecture.md`, `depends_on: db (service_healthy)`, healthcheck `wget -qO- http://127.0.0.1:3000/healthz`.
   - perfil `gates`: `db-test` (postgres:16-alpine, `tmpfs: /var/lib/postgresql/data`, healthcheck) e `gates` (build target `test`, `DATABASE_URL=postgres://catraca:catraca@db-test:5432/catraca_test`, `GATEWAY_DELAY_SCALE=0.01`, `WORKER_POLL_MS=20`).
4. **Scripts** (bash, `set -euo pipefail`, `cd` para a raiz do repo):
   - `up.sh`: `docker compose up -d --build --wait app`; imprime a URL.
   - `down.sh`: `docker compose down --remove-orphans` e `docker compose -p "$GATES_PROJECT" --profile gates down -v --remove-orphans` (mantém o volume `dbdata`).
   - `gates.sh`: `GATES_PROJECT="${COMPOSE_PROJECT_NAME:-$(basename "$PWD")}-gates"`; `docker compose -p $GATES_PROJECT --profile gates run --rm --build gates`; sempre (trap) `down -v` do projeto de gates; repassa o código de saída.
5. **Servidor** (`src/server.ts`): lê config → `createPool` → `migrate` → `runSeed` → `buildApp` → `listen 0.0.0.0:PORT`. Em F01 o worker do gateway ainda não existe (F03 adiciona). `GET /healthz` → `{ok:true}`. SIGTERM/SIGINT fecham app e pool.
6. **`buildApp({ db, config })`** retorna instância Fastify sem `listen` (usada nos testes via `inject`). Registra formbody, cookie, plugin de sessão, rotas de auth e o placeholder `/org/events` (página "Meus eventos" vazia protegida por `requireOrganizer`, que F02 substitui) e `/` (placeholder "Vitrine", que F02 substitui).
7. **Migração `001_auth.sql`**: `users`, `sessions` (ver arquitetura). `migrate.ts` cria `schema_migrations(name text pk, applied_at)` e aplica arquivos novos em ordem, cada um numa transação; usa `pg_advisory_lock` para evitar corrida.
8. **Senha**: `scrypt` com salt aleatório 16 bytes, formato `scrypt$<saltHex>$<hashHex>`; comparação com `timingSafeEqual`.
9. **Sessão**: login cria token `randomBytes(32).toString('hex')` com expiração 7 dias; cookie `sid` (`httpOnly`, `sameSite: 'lax'`, `path: '/'`). Hook `preHandler` global carrega `request.user` (ou `null`). Logout (`POST /logout`) apaga a sessão e o cookie → 303 `/`.
10. **Rotas de auth**: `GET/POST /signup` (nome, e-mail, senha ≥ 6; e-mail normalizado em minúsculas; duplicado → 409 com "E-mail já cadastrado"; sucesso → cria participante, loga, 303 `/`), `GET/POST /login` (falha → 401 "E-mail ou senha inválidos"; sucesso → organizador 303 `/org/events`, participante 303 para `next` (apenas caminhos relativos iniciados por `/`) ou `/`).
11. **Guardas**: `requireOrganizer` (sem user → 302 `/login?next=<url>`; role ≠ organizer → 403 com página "Acesso restrito a organizadores"); `requireParticipant` (sem user → 302 `/login?next=…`; organizador → 403 "Apenas participantes podem comprar").
12. **Layout**: `layout({ title, body, user })` com `<nav>`: Vitrine (`/`), e conforme o usuário — participante: "Meus ingressos" (`/my/tickets`), organizador: "Meus eventos" (`/org/events`), logado: nome + botão "Sair" (form POST `/logout`), visitante: "Entrar" e "Criar conta". `escapeHtml` em todo valor dinâmico.
13. **Seed** (`src/seed.ts`): `INSERT … ON CONFLICT (email) DO UPDATE SET name, role, password_hash` para as 3 contas de `docs/architecture.md` (garante que as credenciais continuem válidas). Executável também via `node dist/seed.js`.
14. **Libs utilitárias** de `docs/architecture.md` (`html`, `ids`, `money`, `dates`) entram em F01, com testes unitários.
15. **Testes** (`test/helpers.ts`): `setupTestDb()` (migra uma vez), `resetDb(db)` (TRUNCATE de todas as tabelas de dados, exceto `schema_migrations`, `RESTART IDENTITY CASCADE`, + seed), `makeApp()` → `{ app, db }`, `login(app, email, password)` → cookie string, `form(obj)` → corpo url-encoded. Vitest config: `fileParallelism: false`, `testTimeout: 20000`, `globalSetup` que migra.

## Fora desta feature
Eventos, compras, gateway (F02+). O placeholder de `/org/events` e `/` só existe para a guarda ser testável.
