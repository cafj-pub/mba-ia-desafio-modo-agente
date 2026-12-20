/**
 * Cancelamento de evento (F06, R11).
 *
 * Numa ÚNICA transação: trava a linha do evento com `lockEvent` (a mesma trava da compra, R07),
 * marca o evento como `cancelled` e transiciona os ingressos: `confirmed → refunded`,
 * `pending → cancelled`; `declined` (e `cancelled`/`refunded`) ficam como estão.
 *
 * Os ingressos mudam num ÚNICO `UPDATE … SET status = CASE …`: se o worker do gateway (F03)
 * estiver confirmando um ingresso pendente no mesmo instante, o UPDATE espera a trava da linha
 * e reavalia a versão já commitada (READ COMMITTED) — o ingresso recém-confirmado vira `refunded`.
 * Com dois UPDATEs separados, esse ingresso escaparia (seria lido como `pending` no primeiro e
 * como `confirmed` no segundo). O worker nunca trava a linha do evento, então não há ciclo de espera.
 */
import type { Db } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import { lockEvent, mapEventRow, EVENT_COLUMNS, type EventRow } from '../events/service.js';

export const CANCEL_MSG = {
  notPublished: 'Só eventos publicados podem ser cancelados',
  alreadyCancelled: 'Evento já cancelado',
} as const;

export type CancelResult =
  | { ok: true; event: EventRow; refunded: number; cancelled: number }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'not_published' | 'already_cancelled'; event: EventRow };

/** Cancela o evento do organizador (R13: de outro organizador ou inexistente → 'not_found'). */
export async function cancelEvent(db: Db, organizerId: string, eventId: string): Promise<CancelResult> {
  return withTransaction(db, async (client) => {
    const event = await lockEvent(client, eventId, organizerId);
    if (!event) return { ok: false, reason: 'not_found' };
    if (event.status === 'cancelled') return { ok: false, reason: 'already_cancelled', event };
    if (event.status !== 'published') return { ok: false, reason: 'not_published', event };

    const { rows } = await client.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now()
        WHERE id = $1
        RETURNING ${EVENT_COLUMNS}`,
      [eventId],
    );
    const { rows: changed } = await client.query<{ status: string }>(
      `UPDATE tickets
          SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END, updated_at = now()
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')
        RETURNING status`,
      [eventId],
    );
    const refunded = changed.filter((r) => r.status === 'refunded').length;
    return { ok: true, event: mapEventRow(rows[0]!), refunded, cancelled: changed.length - refunded };
  });
}
