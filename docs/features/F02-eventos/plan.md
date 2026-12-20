# F02 — Plano

1. `migrations/002_events.sql` (events + tickets + índices). Commit.
2. `src/events/seats.ts` e `src/events/service.ts` (validação, CRUD, publicar, listagens públicas). Commit.
3. `src/events/manage-context.ts` e stubs `src/dashboard/section.ts`, `src/checkin/section.ts`, `src/cancellation/section.ts`. Commit.
4. `src/events/views.ts` + `src/events/routes.ts` (lista, novo, gestão, edit, publish) registrados em `app.ts`, removendo o placeholder de F01. Commit.
5. `src/events/showcase.ts` (vitrine `/`) substituindo o placeholder. Commit.
6. `test/f02-events.test.ts` (F02-AC1..AC7, XF-01). Commit.
7. `./scripts/gates.sh` verde; teste manual: subir, logar como A, criar, publicar, ver na vitrine; B não vê. Commit final.
