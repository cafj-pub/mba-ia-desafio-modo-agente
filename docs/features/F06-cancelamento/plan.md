# F06 — Plano

1. `src/cancellation/service.ts` (transação única com `FOR UPDATE`). Commit.
2. `src/cancellation/routes.ts` + registro em `app.ts`. Commit.
3. `src/cancellation/section.ts` (substitui stub). Commit.
4. `test/f06-cancel.test.ts`. Commit.
5. Gates verdes; teste manual (cartões 0001 e 0003, cancelar antes de 30 s, esperar 45 s). Commit final.
