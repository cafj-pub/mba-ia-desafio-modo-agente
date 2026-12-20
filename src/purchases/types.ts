/**
 * Tipos e mapeamento de linhas de `tickets` (F03). Compartilhado com F04–F07.
 *
 *   const { rows } = await db.query(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1`, [id]);
 *   const ticket = rows[0] ? mapTicketRow(rows[0]) : null;
 */
export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
export type TicketChannel = 'web' | 'partner';

/** Rótulos de status na UI (AGENTS.md, regra 5). */
export const STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

/** Linha de `tickets` em camelCase. */
export type TicketRow = {
  id: string;
  eventId: string;
  code: string;
  userId: string | null;
  buyerEmail: string;
  channel: TicketChannel;
  status: TicketStatus;
  priceCents: number;
  checkedInAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Ingresso + dados do evento (para "Meus ingressos"). */
export type UserTicket = TicketRow & { eventName: string; eventStartsAt: Date; eventVenue: string };

/** Colunas de `tickets` (sem alias) na ordem esperada por `mapTicketRow`. */
export const TICKET_COLUMNS =
  'id, event_id, code, user_id, buyer_email, channel, status, price_cents, checked_in_at, created_at, updated_at';

/** Mesmas colunas, prefixadas por um alias (ex.: `ticketColumns('t')`). */
export function ticketColumns(alias: string): string {
  return TICKET_COLUMNS.split(', ')
    .map((c) => `${alias}.${c}`)
    .join(', ');
}

/** Linha crua do pg (snake_case) → TicketRow. */
export function mapTicketRow(row: Record<string, any>): TicketRow {
  return {
    id: row.id,
    eventId: row.event_id,
    code: row.code,
    userId: row.user_id ?? null,
    buyerEmail: row.buyer_email,
    channel: row.channel,
    status: row.status,
    priceCents: Number(row.price_cents),
    checkedInAt: row.checked_in_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
