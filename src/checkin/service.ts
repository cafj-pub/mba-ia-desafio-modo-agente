/**
 * Check-in (F05) — regra R10. A primeira condição verdadeira vence:
 *   1. código inexistente ou de outro evento → "Ingresso inválido para este evento"
 *   2. evento cancelado                      → "Evento cancelado"
 *   3. ingresso não `confirmed`              → "Ingresso não confirmado"
 *   4. já fez check-in                       → "Ingresso já utilizado"
 *   5. senão grava `checked_in_at`           → "Entrada liberada"
 *
 * Tudo numa transação: o ingresso é travado com `SELECT … FOR UPDATE` (dois check-ins
 * simultâneos do mesmo código não liberam os dois) e o status do evento é lido depois
 * do travamento, já enxergando um cancelamento (F06) que tenha mexido no ingresso antes.
 */
import type { Db } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import { normalizeTicketCode } from '../purchases/service.js';

export const CHECKIN_MSG = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  not_confirmed: 'Ingresso não confirmado',
  used: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;

export type CheckinResultKind = keyof typeof CHECKIN_MSG;
export type CheckinResult = { result: CheckinResultKind; message: string };

function done(result: CheckinResultKind): CheckinResult {
  return { result, message: CHECKIN_MSG[result] };
}

/** Valida e registra a entrada do código `rawCode` no evento `eventId` (ordem de R10). */
export async function checkIn(db: Db, eventId: string, rawCode: unknown): Promise<CheckinResult> {
  const code = normalizeTicketCode(typeof rawCode === 'string' ? rawCode : '');
  if (!code) return done('invalid');

  return withTransaction(db, async (client) => {
    const { rows } = await client.query<{ id: string; event_id: string; status: string; checked_in_at: Date | null }>(
      `SELECT id, event_id, status, checked_in_at FROM tickets WHERE code = $1 FOR UPDATE`,
      [code],
    );
    const ticket = rows[0];
    if (!ticket || ticket.event_id !== eventId) return done('invalid');

    const ev = await client.query<{ status: string }>(`SELECT status FROM events WHERE id = $1`, [eventId]);
    if (ev.rows[0]?.status === 'cancelled') return done('cancelled');

    if (ticket.status !== 'confirmed') return done('not_confirmed');
    if (ticket.checked_in_at !== null) return done('used');

    await client.query(`UPDATE tickets SET checked_in_at = now(), updated_at = now() WHERE id = $1`, [ticket.id]);
    return done('ok');
  });
}
