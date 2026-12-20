/**
 * Serviço de eventos (F02): validação, criação, edição, publicação e listagens.
 *
 * Toda escrita que depende de vagas trava a linha do evento (`lockEvent`, SELECT … FOR UPDATE)
 * na mesma transação antes de contar `occupiedSeats` (R07).
 */
import type { Db, DbClient } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import { parseLocalDateTime } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { parseBRL } from '../lib/money.js';
import { availableSeats, occupiedSeats } from './seats.js';
import { EVENT_COLUMNS, eventColumns, mapEventRow, type EventRow, type PublicEvent } from './types.js';

export type { EventRow, EventStatus, PublicEvent } from './types.js';
export { EVENT_COLUMNS, EVENT_STATUS_LABEL, eventColumns, mapEventRow } from './types.js';
export { availableSeats, occupiedSeats } from './seats.js';

/** Maior inteiro aceito pelas colunas `integer` do Postgres. */
const PG_INT_MAX = 2_147_483_647;

export const MSG = {
  nameRequired: 'Nome é obrigatório',
  venueRequired: 'Local é obrigatório',
  invalidDate: 'Data de início inválida',
  pastDate: 'A data de início precisa estar no futuro',
  invalidCapacity: 'Lotação deve ser um número inteiro maior ou igual a 1',
  capacityTooHigh: 'Lotação muito alta',
  invalidPrice: 'Preço deve ser maior que zero',
  priceTooHigh: 'Preço muito alto',
  notFound: 'Evento não encontrado',
  cancelledEdit: 'Evento cancelado não pode ser editado',
  cancelledPublish: 'Evento cancelado não pode ser publicado',
  capacityBelowOccupied: (n: number) => `A lotação não pode ser menor que as vagas ocupadas (${n})`,
} as const;

/** Valores validados do formulário de evento. */
export type EventInput = {
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
};

/** Valores crus do formulário (para re-preencher em caso de erro). */
export type EventFormValues = {
  name: string;
  venue: string;
  startsAt: string;
  capacity: string;
  price: string;
};

export type ValidationResult = { ok: true; value: EventInput } | { ok: false; errors: string[] };

function field(raw: Record<string, unknown> | null | undefined, key: string): string {
  const v = raw?.[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' ? s : s === undefined || s === null ? '' : String(s);
}

/** Extrai os campos do formulário (name, venue, startsAt, capacity, price) como strings. */
export function formValues(raw: Record<string, unknown> | null | undefined): EventFormValues {
  return {
    name: field(raw, 'name'),
    venue: field(raw, 'venue'),
    startsAt: field(raw, 'startsAt'),
    capacity: field(raw, 'capacity'),
    price: field(raw, 'price'),
  };
}

/**
 * Valida o formulário de evento. `startsAt` é datetime-local em UTC−03:00; `price` em reais
 * ("100", "100,00", "100.00"). Datas iguais ou anteriores a `now` são rejeitadas.
 */
export function validateEventInput(raw: Record<string, unknown> | null | undefined, now: Date = new Date()): ValidationResult {
  const f = formValues(raw);
  const errors: string[] = [];

  const name = f.name.trim();
  if (!name) errors.push(MSG.nameRequired);

  const venue = f.venue.trim();
  if (!venue) errors.push(MSG.venueRequired);

  const startsAt = parseLocalDateTime(f.startsAt);
  if (!startsAt) errors.push(MSG.invalidDate);
  else if (startsAt.getTime() <= now.getTime()) errors.push(MSG.pastDate);

  const capText = f.capacity.trim();
  let capacity = NaN;
  if (!/^\d+$/.test(capText) || (capacity = Number(capText)) < 1) errors.push(MSG.invalidCapacity);
  else if (capacity > PG_INT_MAX) errors.push(MSG.capacityTooHigh);

  const priceCents = parseBRL(f.price);
  if (priceCents === null || priceCents <= 0) errors.push(MSG.invalidPrice);
  else if (priceCents > PG_INT_MAX) errors.push(MSG.priceTooHigh);

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { name, venue, startsAt: startsAt!, capacity, priceCents: priceCents! } };
}

/** Cria o evento como rascunho. */
export async function createEvent(db: Db, organizerId: string, input: EventInput): Promise<EventRow> {
  const { rows } = await db.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING ${EVENT_COLUMNS}`,
    [newId('evt'), organizerId, input.name, input.venue, input.startsAt, input.capacity, input.priceCents],
  );
  return mapEventRow(rows[0]!);
}

/**
 * Trava a linha do evento (SELECT … FOR UPDATE) dentro de uma transação.
 * Com `organizerId`, só encontra eventos desse organizador (R13). Retorna null se não achar.
 * É a mesma trava usada por compra (F03) e cancelamento (F06).
 */
export async function lockEvent(client: DbClient, eventId: string, organizerId?: string): Promise<EventRow | null> {
  const { rows } =
    organizerId === undefined
      ? await client.query(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1 FOR UPDATE`, [eventId])
      : await client.query(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`, [
          eventId,
          organizerId,
        ]);
  return rows[0] ? mapEventRow(rows[0]) : null;
}

export type UpdateEventResult =
  | { ok: true; event: EventRow }
  | { ok: false; reason: 'not_found'; errors: string[] }
  | { ok: false; reason: 'cancelled'; errors: string[]; event: EventRow }
  | { ok: false; reason: 'invalid'; errors: string[]; event: EventRow };

/**
 * Edita todos os campos do evento numa transação com a linha travada (FOR UPDATE).
 * Ordem: não encontrado/de outro → cancelado → validação (data futura etc.) → lotação ≥ ocupadas.
 * O novo preço só vale para compras futuras (cada ingresso guarda seu `price_cents`).
 */
export async function updateEvent(
  db: Db,
  organizerId: string,
  eventId: string,
  raw: Record<string, unknown> | null | undefined,
  now: Date = new Date(),
): Promise<UpdateEventResult> {
  return withTransaction(db, async (client) => {
    const event = await lockEvent(client, eventId, organizerId);
    if (!event) return { ok: false, reason: 'not_found', errors: [MSG.notFound] };
    if (event.status === 'cancelled') return { ok: false, reason: 'cancelled', errors: [MSG.cancelledEdit], event };

    const v = validateEventInput(raw, now);
    if (!v.ok) return { ok: false, reason: 'invalid', errors: v.errors, event };

    const occupied = await occupiedSeats(client, eventId);
    if (v.value.capacity < occupied) {
      return { ok: false, reason: 'invalid', errors: [MSG.capacityBelowOccupied(occupied)], event };
    }

    const { rows } = await client.query(
      `UPDATE events
          SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6, updated_at = now()
        WHERE id = $1
        RETURNING ${EVENT_COLUMNS}`,
      [eventId, v.value.name, v.value.venue, v.value.startsAt, v.value.capacity, v.value.priceCents],
    );
    return { ok: true, event: mapEventRow(rows[0]!) };
  });
}

export type PublishResult = 'ok' | 'not_found' | 'cancelled';

/** draft → published (já publicado = no-op 'ok'; cancelado → 'cancelled'). */
export async function publishEvent(db: Db, organizerId: string, eventId: string): Promise<PublishResult> {
  return withTransaction(db, async (client) => {
    const event = await lockEvent(client, eventId, organizerId);
    if (!event) return 'not_found';
    if (event.status === 'cancelled') return 'cancelled';
    await client.query(
      `UPDATE events SET status = 'published', published_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'draft'`,
      [eventId],
    );
    return 'ok';
  });
}

/** Evento do organizador (R13): de outro organizador ou inexistente → null. */
export async function getOwnedEvent(db: Db | DbClient, organizerId: string, eventId: string): Promise<EventRow | null> {
  const { rows } = await db.query(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`, [
    eventId,
    organizerId,
  ]);
  return rows[0] ? mapEventRow(rows[0]) : null;
}

/** Eventos do organizador, por data de início. */
export async function listOwnedEvents(db: Db, organizerId: string): Promise<EventRow[]> {
  const { rows } = await db.query(
    `SELECT ${EVENT_COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, created_at, id`,
    [organizerId],
  );
  return rows.map(mapEventRow);
}

const PUBLIC_SELECT = `
  SELECT ${eventColumns('e')}, COALESCE(o.n, 0) AS occupied
    FROM events e
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS n FROM tickets t
       WHERE t.event_id = e.id AND t.status IN ('pending', 'confirmed')
    ) o ON true
   WHERE e.status = 'published'`;

function mapPublic(row: Record<string, any>): PublicEvent {
  const event = mapEventRow(row);
  return { ...event, availableSeats: availableSeats(event, Number(row.occupied)) };
}

/** Eventos publicados (não cancelados, não rascunho) com vagas disponíveis, por `startsAt`. Só leitura. */
export async function listPublicEvents(db: Db | DbClient): Promise<PublicEvent[]> {
  const { rows } = await db.query(`${PUBLIC_SELECT} ORDER BY e.starts_at, e.id`);
  return rows.map(mapPublic);
}

/** Evento publicado com vagas disponíveis, ou null (inexistente, rascunho ou cancelado). Só leitura. */
export async function getPublicEvent(db: Db | DbClient, eventId: string): Promise<PublicEvent | null> {
  const { rows } = await db.query(`${PUBLIC_SELECT} AND e.id = $1`, [eventId]);
  return rows[0] ? mapPublic(rows[0]) : null;
}
