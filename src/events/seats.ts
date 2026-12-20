/**
 * Vagas (R05): ocupam vaga os ingressos `pending` e `confirmed`.
 * Para decidir algo com base em vagas (compra, edição de lotação), chame `occupiedSeats`
 * com o client da transação DEPOIS de travar a linha do evento (`lockEvent`, SELECT … FOR UPDATE).
 */
import type { Db, DbClient } from '../db/pool.js';
import type { EventRow } from './types.js';

/** Status de ingresso que ocupam vaga. */
export const OCCUPYING_STATUSES = ['pending', 'confirmed'] as const;

/** Nº de ingressos pending + confirmed do evento. `q` = Pool ou PoolClient (dentro da transação). */
export async function occupiedSeats(q: Db | DbClient, eventId: string): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0]?.n ?? 0;
}

/** Evento cancelado → 0; senão max(0, capacity − occupied). */
export function availableSeats(event: Pick<EventRow, 'status' | 'capacity'>, occupied: number): number {
  if (event.status === 'cancelled') return 0;
  return Math.max(0, event.capacity - occupied);
}
