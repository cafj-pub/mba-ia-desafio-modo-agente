/**
 * Serviço de compra (F03) — usado pela vitrine (F03) e pela API de parceiros (F04).
 *
 * R07: a compra trava a linha do evento (`lockEvent`, SELECT … FOR UPDATE) e só então conta
 * `occupiedSeats` e insere o ingresso, tudo na mesma transação.
 * R08: a decisão do gateway simulado é gravada em `payment_attempts`; o worker a aplica depois.
 */
import { loadConfig } from '../config.js';
import type { Db, DbClient } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import { lockEvent, occupiedSeats } from '../events/service.js';
import { newId, newTicketCode } from '../lib/ids.js';
import { isValidCardNumber, simulateGateway } from './gateway.js';
import { mapTicketRow, TICKET_COLUMNS, ticketColumns, type TicketChannel, type TicketRow, type UserTicket } from './types.js';

export type { TicketChannel, TicketRow, TicketStatus, UserTicket } from './types.js';
export { mapTicketRow, STATUS_LABEL, TICKET_COLUMNS, ticketColumns } from './types.js';
export { isValidCardNumber, simulateGateway } from './gateway.js';

export const PURCHASE_MSG = {
  invalidCard: 'O número do cartão deve ter 16 dígitos',
  soldOut: 'Ingressos esgotados',
  eventNotAvailable: 'Evento não disponível',
} as const;

export type PurchaseInput = {
  eventId: string;
  /** Exatamente 16 dígitos (validado aqui também). Não é armazenado. */
  cardNumber: string;
  buyerEmail: string;
  userId?: string | null;
  channel: TicketChannel;
};

export type PurchaseError = 'invalid_card' | 'event_not_available' | 'sold_out';
export type PurchaseResult = { ok: true; ticket: TicketRow } | { ok: false; error: PurchaseError };

export type PurchaseOptions = {
  /** Multiplicador dos atrasos do gateway. Padrão: `GATEWAY_DELAY_SCALE` do ambiente (1). */
  delayScale?: number;
  /** Fonte de aleatoriedade do gateway (testes). */
  rand?: () => number;
};

const MAX_CODE_ATTEMPTS = 5;

function isUniqueViolation(err: unknown, constraint: string): boolean {
  const e = err as { code?: string; constraint?: string };
  return e?.code === '23505' && e.constraint === constraint;
}

/** INSERT do ingresso com nova tentativa (SAVEPOINT) em caso de colisão do código. */
async function insertTicket(
  client: DbClient,
  values: { eventId: string; userId: string | null; buyerEmail: string; channel: TicketChannel; priceCents: number },
): Promise<TicketRow> {
  for (let attempt = 1; ; attempt++) {
    await client.query('SAVEPOINT ticket_code');
    try {
      const { rows } = await client.query(
        `INSERT INTO tickets (id, event_id, code, user_id, buyer_email, channel, status, price_cents)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
         RETURNING ${TICKET_COLUMNS}`,
        [newId('tkt'), values.eventId, newTicketCode(), values.userId, values.buyerEmail, values.channel, values.priceCents],
      );
      await client.query('RELEASE SAVEPOINT ticket_code');
      return mapTicketRow(rows[0]!);
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT ticket_code');
      if (attempt >= MAX_CODE_ATTEMPTS || !isUniqueViolation(err, 'tickets_code_key')) throw err;
    }
  }
}

/**
 * Compra um ingresso: valida o cartão, trava o evento, confere vaga, cria o ingresso `pending`
 * com o preço vigente e um código único, e agenda a resposta do gateway. Não espera o gateway.
 */
export async function purchaseTicket(db: Db, input: PurchaseInput, opts: PurchaseOptions = {}): Promise<PurchaseResult> {
  if (!isValidCardNumber(input.cardNumber)) return { ok: false, error: 'invalid_card' };
  const scale = opts.delayScale ?? loadConfig().gatewayDelayScale;
  const decision = simulateGateway(input.cardNumber, scale, opts.rand);

  return withTransaction(db, async (client) => {
    const event = await lockEvent(client, input.eventId);
    if (!event || event.status !== 'published') return { ok: false, error: 'event_not_available' };

    const occupied = await occupiedSeats(client, event.id);
    if (occupied >= event.capacity) return { ok: false, error: 'sold_out' };

    const ticket = await insertTicket(client, {
      eventId: event.id,
      userId: input.userId ?? null,
      buyerEmail: input.buyerEmail,
      channel: input.channel,
      priceCents: event.priceCents,
    });
    await client.query(
      `INSERT INTO payment_attempts (ticket_id, approve, respond_at)
       VALUES ($1, $2, clock_timestamp() + make_interval(secs => $3::double precision / 1000))`,
      [ticket.id, decision.approve, decision.delayMs],
    );
    return { ok: true, ticket };
  });
}

/** Ingresso pelo id (qualquer canal), ou null. */
export async function getTicketById(db: Db | DbClient, id: string): Promise<TicketRow | null> {
  const { rows } = await db.query(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1`, [id]);
  return rows[0] ? mapTicketRow(rows[0]) : null;
}

/** Normaliza o código digitado: `trim().toUpperCase()`. */
export function normalizeTicketCode(code: string): string {
  return String(code ?? '').trim().toUpperCase();
}

/** Ingresso pelo código (normalizado com `trim().toUpperCase()`), ou null. */
export async function getTicketByCode(db: Db | DbClient, code: string): Promise<TicketRow | null> {
  const { rows } = await db.query(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE code = $1`, [normalizeTicketCode(code)]);
  return rows[0] ? mapTicketRow(rows[0]) : null;
}

/** Ingressos do participante com dados do evento, mais recentes primeiro. */
export async function listUserTickets(db: Db | DbClient, userId: string): Promise<UserTicket[]> {
  const { rows } = await db.query(
    `SELECT ${ticketColumns('t')}, e.name AS event_name, e.starts_at AS event_starts_at, e.venue AS event_venue
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.user_id = $1
      ORDER BY t.created_at DESC, t.id`,
    [userId],
  );
  return rows.map((r) => ({
    ...mapTicketRow(r),
    eventName: r.event_name,
    eventStartsAt: r.event_starts_at,
    eventVenue: r.event_venue,
  }));
}
