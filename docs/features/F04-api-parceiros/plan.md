# F04 — Plano

1. `src/partner/routes.ts`: plugin com hook de chave, error/not-found handlers. Registrar em `app.ts`. Commit.
2. `GET /events` e `GET /tickets/:id`. Commit.
3. `POST /events/:id/purchases` com validação e mapeamento de erros. Commit.
4. `scripts/burst.sh`. Commit.
5. `test/f04-partner.test.ts` (todos os critérios + XF-05..08). Commit.
6. Gates verdes; teste manual com curl no ambiente subido (inclusive rajada 2×). Commit final.
