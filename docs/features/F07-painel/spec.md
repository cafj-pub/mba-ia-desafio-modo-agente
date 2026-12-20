# F07 — Painel do evento · Spec

PRD: F07-AC1..AC3, XF-15..XF-17. Consome P01.4, P02.3, P02.4, P03.1.

## Decisões técnicas
1. **Serviço** `src/dashboard/service.ts` — `getDashboard(db, event)`, uma query sobre `tickets` do evento (vitrine e API juntas, sem filtro de canal):
   ```sql
   SELECT count(*) FILTER (WHERE status='confirmed')                              AS confirmed,
          count(*) FILTER (WHERE status='pending')                                AS pending,
          count(*) FILTER (WHERE status='confirmed' AND checked_in_at IS NOT NULL) AS checkins,
          count(*) FILTER (WHERE status='refunded')                               AS refunded,
          coalesce(sum(price_cents) FILTER (WHERE status='confirmed'), 0)         AS revenue_cents
     FROM tickets WHERE event_id = $1;
   ```
   `available = availableSeats(event, confirmed + pending)` (F02, R05: cancelado → 0). Receita usa o `price_cents` gravado em cada ingresso (preço vigente na compra, R03). Estorno nunca entra na receita.
2. **Seção** `src/dashboard/section.ts` (substitui stub): `<section id="painel"><h2>Painel</h2><dl>` com, nesta ordem e rótulos exatos: Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita (`formatBRL`, ex. "R$ 350,00"), Estornados. Cada `<dd>` tem `data-metric="confirmed|pending|checkins|available|revenue|refunded"` para verificação por comando. Só é renderizada dentro da página de gestão, que já aplica `requireOrganizer` + `getOwnedEvent` (R13).
3. **Testes** `test/f07-dashboard.test.ts`: números com ingressos criados por `purchaseTicket` (F03) em canais web e partner, mudança de preço entre compras (100 + 100 + 150 = R$ 350,00), check-in (via SQL ou F05), cancelado (estornados contam, receita 0, vagas 0), aumento de lotação reflete em vagas, B → 404 sem números.
