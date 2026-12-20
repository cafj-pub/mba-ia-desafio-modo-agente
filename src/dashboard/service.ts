/**
 * Painel do evento (F07, R12): números do evento numa única query sobre `tickets`
 * (vitrine e API de parceiros juntas, sem filtro de canal).
 */
import type { Db, DbClient } from '../db/pool.js';
import { availableSeats } from '../events/seats.js';
import type { EventRow } from '../events/types.js';

export type Dashboard = {
  /** Ingressos confirmados (inclui os com check-in). */
  confirmed: number;
  pending: number;
  /** Confirmados com `checked_in_at` preenchido. */
  checkins: number;
  /** R05: lotação − (confirmados + pendentes); evento cancelado → 0. */
  available: number;
  /** Soma do `price_cents` gravado em cada ingresso confirmado (R03). Estorno nunca entra. */
  revenueCents: number;
  refunded: number;
};

export async function getDashboard(
  q: Db | DbClient,
  event: Pick<EventRow, 'id' | 'status' | 'capacity'>,
): Promise<Dashboard> {
  const { rows } = await q.query<{
    confirmed: number;
    pending: number;
    checkins: number;
    refunded: number;
    revenue_cents: string;
  }>(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int                                AS confirmed,
            count(*) FILTER (WHERE status = 'pending')::int                                  AS pending,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL)::int  AS checkins,
            count(*) FILTER (WHERE status = 'refunded')::int                                 AS refunded,
            coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)::bigint        AS revenue_cents
       FROM tickets
      WHERE event_id = $1`,
    [event.id],
  );
  const r = rows[0]!;
  return {
    confirmed: r.confirmed,
    pending: r.pending,
    checkins: r.checkins,
    available: availableSeats(event, r.confirmed + r.pending),
    revenueCents: Number(r.revenue_cents),
    refunded: r.refunded,
  };
}
