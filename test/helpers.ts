/**
 * Helpers de teste compartilhados por todas as features.
 *
 *   const { app, db, close } = await makeApp();   // afterAll(close)
 *   beforeEach(() => resetDb(db));                // TRUNCATE de tudo + seed
 *   const cookie = await login(app, SEED.organizerA.email, SEED_PASSWORD);
 *   await postForm(app, '/org/events', { name: 'X' }, cookie);
 *   const worker = startTestWorker(db);           // F03: gateway assíncrono; afterAll(() => worker.stop())
 */
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool, type Db } from '../src/db/pool.js';
import { startGatewayWorker, type GatewayWorker } from '../src/purchases/worker.js';
import { runSeed, SEED_ACCOUNTS, SEED_PASSWORD } from '../src/seed.js';

export { SEED_ACCOUNTS as SEED, SEED_PASSWORD };

export type TestApp = { app: FastifyInstance; db: Db; config: Config; close: () => Promise<void> };

function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definido: rode os testes via ./scripts/gates.sh');
  return url;
}

/** Aplica as migrações no banco de teste (o globalSetup já chama uma vez). */
export async function setupTestDb(): Promise<void> {
  const db = createPool(testDatabaseUrl());
  try {
    await migrate(db);
  } finally {
    await db.end();
  }
}

/** Cria app + pool contra o banco de teste. Chame `close()` no afterAll. */
export async function makeApp(overrides: Partial<Config> = {}): Promise<TestApp> {
  const config: Config = { ...loadConfig(), databaseUrl: testDatabaseUrl(), ...overrides };
  const db = createPool(config.databaseUrl);
  const app = buildApp({ db, config });
  await app.ready();
  return {
    app,
    db,
    config,
    close: async () => {
      await stopTestWorkers();
      await app.close();
      await db.end();
    },
  };
}

/** Esvazia todas as tabelas de dados (exceto schema_migrations) e reaplica a seed. */
export async function resetDb(db: Db): Promise<void> {
  const { rows } = await db.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
  );
  if (rows.length) {
    const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
    await db.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
  }
  await runSeed(db);
}

/** Corpo application/x-www-form-urlencoded. */
export function form(data: Record<string, string | number | boolean | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) if (v !== undefined && v !== null) params.append(k, String(v));
  return params.toString();
}

/** POST de formulário (com cookie opcional). */
export function postForm(
  app: FastifyInstance,
  url: string,
  data: Record<string, string | number | boolean | undefined | null>,
  cookie?: string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
    payload: form(data),
  });
}

/** GET com cookie opcional. */
export function get(app: FastifyInstance, url: string, cookie?: string): Promise<LightMyRequestResponse> {
  return app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
}

/** Extrai "sid=<token>" do Set-Cookie da resposta (ou null). */
export function sessionCookie(res: LightMyRequestResponse): string | null {
  const c = res.cookies.find((c) => c.name === 'sid' && c.value);
  return c ? `sid=${c.value}` : null;
}

/** Faz login via POST /login e devolve o header Cookie ("sid=…"). Falha se não vier 303. */
export async function login(app: FastifyInstance, email: string, password: string): Promise<string> {
  const res = await postForm(app, '/login', { email, password });
  const cookie = sessionCookie(res);
  if (res.statusCode !== 303 || !cookie) {
    throw new Error(`login(${email}) falhou: HTTP ${res.statusCode}`);
  }
  return cookie;
}

/**
 * Inicia o worker do gateway (F03) contra o pool de teste, com `WORKER_POLL_MS` (gates: 20 ms).
 * Chame `await worker.stop()` no afterAll ANTES de `close()` — não deixa timers entre arquivos.
 * Os atrasos do gateway seguem `GATEWAY_DELAY_SCALE` (gates: 0.01).
 */
export function startTestWorker(db: Db, pollMs: number = loadConfig().workerPollMs || 20): GatewayWorker {
  const inner = startGatewayWorker(db, { pollMs });
  const worker: GatewayWorker = {
    stop: async () => {
      activeWorkers.delete(worker);
      await inner.stop();
    },
  };
  activeWorkers.add(worker);
  return worker;
}

const activeWorkers = new Set<GatewayWorker>();

/** Para todos os workers iniciados por `startTestWorker` (o `close()` de `makeApp` já chama). */
export async function stopTestWorkers(): Promise<void> {
  await Promise.all([...activeWorkers].map((w) => w.stop()));
}

/** Espera `check()` ficar verdadeiro (polling a cada `intervalMs`), ou falha após `timeoutMs`. */
export async function waitFor(check: () => Promise<boolean>, timeoutMs = 5000, intervalMs = 20): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`waitFor: condição não satisfeita em ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
