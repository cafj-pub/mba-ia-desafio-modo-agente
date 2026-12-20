/**
 * Gateway de pagamento simulado (F03, R08). Decide pelo final do cartão se aprova e quando "responde".
 * A decisão é persistida em `payment_attempts` e aplicada depois pelo worker (`worker.ts`).
 *
 * | Final | approve | atraso (ms, antes da escala) |
 * | 0001  | true    | 2000–4500   |
 * | 0002  | false   | 2000–4500   |
 * | 0003  | true    | 30000–39000 |
 * | 0004  | false   | 30000–39000 |
 * | outro | false   | 2000–4500   |
 */

export type GatewayDecision = { approve: boolean; delayMs: number };

const FAST: [number, number] = [2000, 4500];
const SLOW: [number, number] = [30000, 39000];

/** Cartão válido: exatamente 16 dígitos. */
export function isValidCardNumber(cardNumber: unknown): cardNumber is string {
  return typeof cardNumber === 'string' && /^\d{16}$/.test(cardNumber);
}

/** Normaliza a entrada do formulário/API: remove espaços (inclusive entre grupos de dígitos). */
export function normalizeCardNumber(cardNumber: unknown): string {
  return typeof cardNumber === 'string' ? cardNumber.replace(/\s+/g, '') : '';
}

/** Decisão do gateway para o cartão. `scale` multiplica o atraso (padrão 1; testes 0.01). */
export function simulateGateway(cardNumber: string, scale = 1, rand: () => number = Math.random): GatewayDecision {
  const suffix = cardNumber.slice(-4);
  let approve = false;
  let range = FAST;
  if (suffix === '0001') approve = true;
  else if (suffix === '0003') {
    approve = true;
    range = SLOW;
  } else if (suffix === '0004') range = SLOW;
  const [min, max] = range;
  const delayMs = Math.round((min + rand() * (max - min)) * scale);
  return { approve, delayMs };
}
