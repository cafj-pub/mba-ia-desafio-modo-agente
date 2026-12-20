# F02 — Eventos: gestão, publicação e vitrine · Spec

PRD: F02-AC1..AC7, XF-01. Provides P02.1–P02.5. Consome P01.1, P01.3, P01.4.

## Decisões técnicas
1. **Migração `002_events.sql`**: tabelas `events` e `tickets` exatamente como em `docs/architecture.md` (tickets é criada aqui; F02 só a lê). Checks de banco: `capacity >= 1`, `price_cents > 0`, enums de status.
2. **`src/events/seats.ts`** (R05):
   - `occupiedSeats(q, eventId)`: `SELECT count(*) FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')` (`q` = Pool ou PoolClient).
   - `availableSeats(event, occupied)`: `status='cancelled'` → 0; senão `max(0, capacity - occupied)`.
3. **`src/events/service.ts`**:
   - `validateEventInput(raw, now)` → `{ ok, value }` ou `{ ok:false, errors: string[] }`. Campos do form: `name`, `venue`, `startsAt` (datetime-local), `capacity`, `price` (reais, aceita `100`, `100,00`, `100.00`). Mensagens: "Nome é obrigatório", "Local é obrigatório", "Data de início inválida", "A data de início precisa estar no futuro", "Lotação deve ser um número inteiro maior ou igual a 1", "Preço deve ser maior que zero".
   - `createEvent(db, organizerId, input)` → status `draft`.
   - `updateEvent(db, organizerId, eventId, input)`: transação; `SELECT … FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE`; se `cancelled` → erro "Evento cancelado não pode ser editado"; valida data futura; `occupied = occupiedSeats(client)`; se `capacity < occupied` → erro "A lotação não pode ser menor que as vagas ocupadas (N)"; atualiza todos os campos (o novo `price_cents` só afeta compras futuras porque cada ticket grava seu próprio `price_cents`).
   - `publishEvent(db, organizerId, eventId)`: só `draft → published` (`UPDATE … WHERE status='draft'`); cancelado → "Evento cancelado não pode ser publicado"; já publicado → no-op.
   - `getOwnedEvent(db, organizerId, eventId)`, `listOwnedEvents(db, organizerId)`.
   - `listPublicEvents(db)` e `getPublicEvent(db, id)`: `status='published'` com `availableSeats` calculado numa única query (`capacity - count(pending|confirmed)`), ordenado por `starts_at`.
4. **Rotas do organizador** (`src/events/routes.ts`, todas com `requireOrganizer`): substitui o placeholder de F01.
   - `GET /org/events`: tabela dos eventos do organizador (nome, data, status em PT: rascunho/publicado/cancelado, link para gestão) + link "Novo evento".
   - `GET /org/events/new`, `POST /org/events` → sucesso 303 `/org/events/:id`; erro 422 com as mensagens e os valores preenchidos.
   - `GET /org/events/:id`: página de gestão. Evento não encontrado ou de outro organizador → **404 "Evento não encontrado"** sem nenhum dado. Conteúdo: dados do evento, status, form de edição (omitido se cancelado, com aviso "Evento cancelado"), botão "Publicar" se rascunho, e na ordem: `renderDashboardSection(ctx)`, `renderCheckinSection(ctx)`, `renderCancelSection(ctx)`.
   - `POST /org/events/:id/edit`: erro → 422 com a página de gestão e a mensagem; sucesso → 303 para a gestão.
   - `POST /org/events/:id/publish` → 303 para a gestão (erro → 409 com mensagem).
5. **Pontos de extensão** (stubs criados por F02, cada feature de W4 substitui o seu arquivo):
   - `src/dashboard/section.ts` → `renderDashboardSection(ctx): Promise<string>` retorna `''`.
   - `src/checkin/section.ts` → `renderCheckinSection(ctx)` retorna `''`.
   - `src/cancellation/section.ts` → `renderCancelSection(ctx)` retorna `''`.
   - Tipo `ManageCtx = { db, event: EventRow, flash?: { kind: string; message: string; ok?: boolean } }` em `src/events/manage-context.ts`. F02 exporta `renderManagePage(ctx, { status?, errors? })` para que outras features possam re-renderizar a página com uma mensagem (`flash`).
6. **Vitrine** (`src/events/showcase.ts`): `GET /` (substitui placeholder) lista `listPublicEvents`: nome, data/hora (`dd/mm/aaaa hh:mm`), local, preço (`R$ 100,00`), vagas disponíveis ou **"Ingressos esgotados"** se 0, link para `/events/:id` (rota de F03).
7. **Testes**: `test/f02-events.test.ts` cobrindo todos os critérios, inserindo tickets diretamente em SQL quando precisar de vagas ocupadas.
