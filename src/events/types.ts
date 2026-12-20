/**
 * Tipos e mapeamento de linhas de `events` (F02). Compartilhado com F03–F07.
 *
 *   const { rows } = await client.query(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1 FOR UPDATE`, [id]);
 *   const event = rows[0] ? mapEventRow(rows[0]) : null;
 */
export type EventStatus = 'draft' | 'published' | 'cancelled';

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

/** Linha de `events` em camelCase. */
export type EventRow = {
  id: string;
  organizerId: string;
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  cancelledAt: Date | null;
};

/** EventRow + vagas disponíveis (vitrine / API de parceiros). */
export type PublicEvent = EventRow & { availableSeats: number };

/** Colunas de `events` (sem alias de tabela) na ordem esperada por `mapEventRow`. */
export const EVENT_COLUMNS =
  'id, organizer_id, name, venue, starts_at, capacity, price_cents, status, created_at, updated_at, published_at, cancelled_at';

/** Mesmas colunas, prefixadas por um alias (ex.: `eventColumns('e')` → "e.id, e.organizer_id, …"). */
export function eventColumns(alias: string): string {
  return EVENT_COLUMNS.split(', ')
    .map((c) => `${alias}.${c}`)
    .join(', ');
}

/** Linha crua do pg (snake_case) → EventRow. */
export function mapEventRow(row: Record<string, any>): EventRow {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    venue: row.venue,
    startsAt: row.starts_at,
    capacity: Number(row.capacity),
    priceCents: Number(row.price_cents),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at ?? null,
    cancelledAt: row.cancelled_at ?? null,
  };
}
