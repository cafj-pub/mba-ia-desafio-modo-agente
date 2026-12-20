export type Config = {
  port: number;
  databaseUrl: string;
  partnerApiKey: string;
  gatewayDelayScale: number;
  workerPollMs: number;
};

function num(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Variável de ambiente inválida: ${name}=${value}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: num(env.PORT, 3000, 'PORT'),
    databaseUrl: env.DATABASE_URL || 'postgres://catraca:catraca@db:5432/catraca',
    partnerApiKey: env.PARTNER_API_KEY || 'catraca-parceiro-dev',
    gatewayDelayScale: num(env.GATEWAY_DELAY_SCALE, 1, 'GATEWAY_DELAY_SCALE'),
    workerPollMs: num(env.WORKER_POLL_MS, 250, 'WORKER_POLL_MS'),
  };
}
