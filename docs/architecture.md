# Arquitetura e convenções compartilhadas

## Stack
- **Node.js 22 + TypeScript** (ESM, `"type": "module"`, `tsc` → `dist/`).
- **Fastify 5** servindo HTML server-rendered (template literals com `escapeHtml`) e a API JSON de parceiros no mesmo processo e porta.
- **PostgreSQL 16** via `pg` (SQL puro, sem ORM). Migrações em `migrations/NNN_*.sql`, aplicadas na subida (`src/db/migrate.ts`, tabela `schema_migrations`).
- Senhas com `crypto.scrypt` (sem dependência nativa). Sessão em tabela `sessions` + cookie `sid` (httpOnly, SameSite=Lax).
- Formulários: `@fastify/formbody`; cookies: `@fastify/cookie`.
- Testes: **Vitest** com `app.inject` contra Postgres real (efêmero, nos gates), arquivos em série (`fileParallelism: false`).
- Tudo roda em Docker Compose: `db` (Postgres) e `app`; perfil `gates` com `db-test` (tmpfs) e `gates`.

## Layout de código
```
src/
  server.ts            entrypoint: migra, roda seed, inicia worker do gateway, escuta
  app.ts               buildApp(deps): registra plugins e rotas de todas as features
  config.ts            leitura de env (PORT, DATABASE_URL, PARTNER_API_KEY, GATEWAY_DELAY_SCALE, WORKER_POLL_MS)
  db/pool.ts           createPool(url); tipo Db = pg.Pool
  db/migrate.ts        aplica migrations/*.sql em ordem
  seed.ts              upsert idempotente das contas da seed
  lib/html.ts          escapeHtml, html`` (tag), layout(title, body, user)
  lib/ids.ts           newId(prefix) → "evt_xxxxxxxxxx"; newTicketCode() → 8 chars [A-Z2-9]
  lib/money.ts         parseBRL("150,00"|"150.00"|"150") → cents; formatBRL(cents) → "R$ 1.234,50"
  lib/dates.ts         parseLocalDateTime("2026-12-05T21:00") → Date (UTC−03:00); toIsoBrt(date) → "2026-12-05T21:00:00-03:00"; toInputValue(date)
  auth/                F01: password.ts, session.ts (plugin que decora request.user), guards.ts (requireOrganizer, requireParticipant), routes.ts
  events/              F02: service.ts, seats.ts, routes.ts (org), showcase.ts (vitrine /), views.ts
  purchases/           F03: service.ts, gateway.ts, worker.ts, routes.ts (/events/:id, /my/tickets), views.ts
  partner/             F04: routes.ts
  checkin/             F05: service.ts, routes.ts, section.ts
  cancellation/        F06: service.ts, routes.ts, section.ts
  dashboard/           F07: service.ts, section.ts
migrations/            001_auth.sql (F01), 002_events.sql (F02), 003_payments.sql (F03)
test/                  helpers.ts + um arquivo por feature (f01-*.test.ts, ...)
scripts/               up.sh, down.sh, gates.sh
```

## Modelo de dados (Postgres)
```sql
-- F01
users(id text pk, name text, email text unique (lowercase), password_hash text,
      role text check in ('participant','organizer'), created_at timestamptz)
sessions(token text pk, user_id text fk users, created_at, expires_at timestamptz)

-- F02 (tickets é criada aqui para que vagas e lotação existam desde F02)
events(id text pk 'evt_…', organizer_id text fk users, name text, venue text,
       starts_at timestamptz, capacity int check >= 1, price_cents int check > 0,
       status text check in ('draft','published','cancelled') default 'draft',
       created_at, updated_at, published_at, cancelled_at)
tickets(id text pk 'tkt_…', event_id text fk events, code text unique (8 chars),
        user_id text null fk users, buyer_email text, channel text check in ('web','partner'),
        status text check in ('pending','confirmed','declined','cancelled','refunded'),
        price_cents int, checked_in_at timestamptz null, created_at, updated_at)
index tickets(event_id, status)

-- F03
payment_attempts(id bigserial pk, ticket_id text fk tickets unique, approve boolean,
                 respond_at timestamptz, processed_at timestamptz null)
index payment_attempts(respond_at) where processed_at is null
```

## Contratos internos (assinaturas)
```ts
// F01
type User = { id: string; name: string; email: string; role: 'participant' | 'organizer' };
// request.user: User | null (decorado em todas as rotas)
requireOrganizer(req, reply)   // preHandler: sem user → 302 /login; não organizador → 403
requireParticipant(req, reply) // preHandler: sem user → 302 /login?next=…; organizador → 403

// F02
type EventRow = { id; organizerId; name; venue; startsAt: Date; capacity; priceCents; status; ... };
getOwnedEvent(db, organizerId, eventId): Promise<EventRow | null>
listPublicEvents(db): Promise<Array<EventRow & { availableSeats: number }>>   // published, ordem startsAt
getPublicEvent(db, eventId): Promise<(EventRow & { availableSeats }) | null>
occupiedSeats(client, eventId): Promise<number>        // pending + confirmed
availableSeats(event, occupied): number                // cancelled → 0; senão max(0, capacity - occupied)
// Extensões da página de gestão (cada feature de W4 substitui o seu stub):
renderCheckinSection(ctx), renderDashboardSection(ctx), renderCancelSection(ctx): Promise<string>
// ctx = { db, event: EventRow, flash?: { kind: 'checkin'|'cancel'|..., message: string } }

// F03
purchaseTicket(db, { eventId, cardNumber, buyerEmail, userId?: string, channel: 'web'|'partner' })
  : Promise<{ ok: true, ticket } | { ok: false, error: 'invalid_card'|'event_not_available'|'sold_out' }>
getTicketById(db, id), getTicketByCode(db, code)
STATUS_LABEL: Record<TicketStatus, string>
startGatewayWorker(db, { pollMs }): { stop(): Promise<void> }
```

## Convenções
- IDs: `evt_` / `tkt_` / `usr_` + 10 chars base36 aleatórios (`crypto.randomBytes`).
- Código de ingresso: 8 chars de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`; colisão → nova tentativa (unique constraint).
- Datas: formulário `datetime-local` interpretado em UTC−03:00; API devolve ISO com `-03:00`.
- Dinheiro: sempre centavos (`int`); exibição `R$ 1.234,50`.
- Erros de formulário: re-renderiza a página com status 400/409/422 e mensagem visível; sucesso → redirect 303.
- Página "não encontrado" (inclui evento de outro organizador): status 404, corpo genérico "Evento não encontrado", sem nome/números do evento.
- Respostas da API de parceiros: JSON sempre, `content-type: application/json`.
- Rotas da página de gestão: `GET /org/events/:id`, e `POST /org/events/:id/{edit,publish,cancel,checkin}`.
- Mensagens de check-in/cancelamento podem ser passadas por query (`?msg=`) num redirect ou renderizadas diretamente na resposta do POST (preferido: render direto com status 200).

## Configuração (env)
| Var | Padrão | Uso |
|---|---|---|
| `PORT` | 3000 | porta HTTP dentro do container |
| `WEB_PORT` | 3000 | porta publicada no host (compose) |
| `DATABASE_URL` | `postgres://catraca:catraca@db:5432/catraca` | |
| `PARTNER_API_KEY` | `catraca-parceiro-dev` | chave aceita em `X-Api-Key` |
| `GATEWAY_DELAY_SCALE` | `1` | multiplica os atrasos do gateway (testes: 0.01) |
| `WORKER_POLL_MS` | `250` | intervalo do worker do gateway |
| `SESSION_SECRET` | não usado | sessões são tokens aleatórios no banco |

## Contas da seed (fictícias)
| Papel | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | Organizador A | `organizador.a@catraca.test` | `catraca123` |
| Organizador B | Organizador B | `organizador.b@catraca.test` | `catraca123` |
| Participante | Participante Seed | `participante@catraca.test` | `catraca123` |
