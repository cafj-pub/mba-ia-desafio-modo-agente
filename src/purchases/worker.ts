/**
 * Worker do gateway simulado (F03, R08/R11). A cada `pollMs`, aplica as respostas vencidas
 * de `payment_attempts` (respond_at <= now()) aos ingressos — só se o ingresso ainda estiver `pending`.
 *
 * Cada resposta é processada numa transação curta própria (`FOR UPDATE SKIP LOCKED`, uma linha),
 * de modo que várias instâncias do worker não processam a mesma tentativa e a transação nunca
 * segura mais de um ingresso travado (sem ciclos de deadlock com o cancelamento de F06).
 */
import type { Db } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';

export type GatewayWorker = { stop(): Promise<void> };
export type GatewayWorkerOptions = {
  /** Intervalo entre varreduras (ms). Padrão 250. */
  pollMs?: number;
  /** Máximo de respostas aplicadas por varredura. Padrão 100. */
  batchSize?: number;
  /** Destino dos erros (padrão console.error). */
  onError?: (err: unknown) => void;
};

/** Aplica UMA resposta vencida. Retorna false se não havia nenhuma disponível. */
async function processOne(db: Db): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<{ id: string; ticket_id: string; approve: boolean }>(
      `SELECT id, ticket_id, approve FROM payment_attempts
        WHERE processed_at IS NULL AND respond_at <= now()
        ORDER BY respond_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1`,
    );
    const attempt = rows[0];
    if (!attempt) return false;
    // R11: resposta tardia não altera ingresso cancelado/estornado (nem já respondido).
    await client.query(
      `UPDATE tickets
          SET status = CASE WHEN $2::boolean THEN 'confirmed' ELSE 'declined' END, updated_at = now()
        WHERE id = $1 AND status = 'pending'`,
      [attempt.ticket_id, attempt.approve],
    );
    await client.query('UPDATE payment_attempts SET processed_at = now() WHERE id = $1', [attempt.id]);
    return true;
  });
}

/** Processa as respostas vencidas (até `batchSize`). Retorna quantas foram aplicadas. Útil em testes. */
export async function processDueAttempts(db: Db, batchSize = 100): Promise<number> {
  let n = 0;
  while (n < batchSize && (await processOne(db))) n++;
  return n;
}

/** Inicia o laço do worker. `stop()` cancela o próximo ciclo e espera o ciclo em andamento terminar. */
export function startGatewayWorker(db: Db, opts: GatewayWorkerOptions = {}): GatewayWorker {
  const pollMs = opts.pollMs ?? 250;
  const batchSize = opts.batchSize ?? 100;
  const onError = opts.onError ?? ((err: unknown) => console.error('[gateway-worker]', err));
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<void> = Promise.resolve();

  const tick = async () => {
    timer = null;
    if (stopped) return;
    try {
      await processDueAttempts(db, batchSize);
    } catch (err) {
      if (!stopped) onError(err);
    }
    if (!stopped) timer = setTimeout(schedule, pollMs);
  };
  const schedule = () => {
    running = tick();
  };

  schedule();

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      await running;
    },
  };
}
