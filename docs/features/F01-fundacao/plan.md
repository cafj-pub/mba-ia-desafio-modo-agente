# F01 — Plano

1. **Esqueleto**: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.dockerignore`; gerar `package-lock.json` via `docker run node:22-alpine npm install`. Commit.
2. **Docker**: `Dockerfile` (deps/build/runtime/test), `docker-compose.yml` (db, app, perfil gates). Commit.
3. **Scripts**: `scripts/up.sh`, `down.sh`, `gates.sh` (executáveis). Commit.
4. **Plataforma**: `config.ts`, `db/pool.ts`, `db/migrate.ts`, `migrations/001_auth.sql`, `lib/*`, `server.ts`, `app.ts` com `/healthz`. Commit.
5. **Auth**: `auth/password.ts`, `auth/session.ts`, `auth/guards.ts`, `auth/routes.ts`, layout e placeholders `/` e `/org/events`. Commit.
6. **Seed**: `seed.ts` idempotente chamado no `server.ts`. Commit.
7. **Testes**: `test/helpers.ts`, `test/f01-lib.test.ts`, `test/f01-auth.test.ts` cobrindo F01-AC4..AC6. Commit.
8. **Verificação**: `./scripts/gates.sh` verde; `./scripts/up.sh`, login das 3 contas via curl, `./scripts/down.sh`, `docker ps` vazio do projeto, `up.sh` de novo. Commit final.
