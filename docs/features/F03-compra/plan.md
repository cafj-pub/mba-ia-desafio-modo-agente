# F03 — Plano

1. `migrations/003_payments.sql` (`payment_attempts` + índice parcial). Commit.
2. `src/purchases/gateway.ts` (tabela de finais, escala) + testes unitários. Commit.
3. `src/purchases/service.ts` (`purchaseTicket` com `FOR UPDATE`, consultas, rótulos). Commit.
4. `src/purchases/worker.ts` + início/parada em `server.ts`; `test/helpers.ts` ganha `startTestWorker`. Commit.
5. `src/purchases/views.ts` + `routes.ts` (`/events/:id`, compra, `/my/tickets`), registrados em `app.ts`. Commit.
6. Testes `f03-purchase.test.ts` (AC1–AC5, AC7–AC9, XF-02..04) e `f03-concurrency.test.ts` (AC6, várias rodadas). Commit.
7. Gates verdes; teste manual no ambiente subido com cartão 0001 (confirma em ≤ 5 s). Commit final.
