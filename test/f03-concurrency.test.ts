/**
 * F03-AC6 (R07): 30 compras simultâneas em evento de lotação 5 → exatamente 5 ingressos.
 * Repetido em eventos novos (3 rodadas pelo serviço + 1 rodada pela rota HTTP), com o pool de 10 conexões.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, publishEvent } from '../src/events/service.js';
import { purchaseTicket, type PurchaseResult } from '../src/purchases/service.js';
import { login, makeApp, postForm, resetDb, SEED, SEED_PASSWORD, startTestWorker, type TestApp } from './helpers.js';

let t: TestApp;
let organizerId: string;

const DAY = 24 * 60 * 60 * 1000;

async function newPublishedEvent(capacity: number): Promise<string> {
  const event = await createEvent(t.db, organizerId, {
    name: `Concorrência ${Date.now()}`,
    venue: 'Bar do Teste',
    startsAt: new Date(Date.now() + 10 * DAY),
    capacity,
    priceCents: 5000,
  });
  expect(await publishEvent(t.db, organizerId, event.id)).toBe('ok');
  return event.id;
}

async function occupied(eventId: string): Promise<number> {
  const { rows } = await t.db.query(
    `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0].n;
}

beforeAll(async () => {
  t = await makeApp();
  await resetDb(t.db);
  const { rows } = await t.db.query('SELECT id FROM users WHERE email = $1', [SEED.organizerA.email]);
  organizerId = rows[0].id;
});
afterAll(async () => {
  await t.close();
});

describe('F03-AC6 (R07): lotação sob concorrência', () => {
  it('o pool tem pelo menos 10 conexões', () => {
    expect(t.db.options.max).toBeGreaterThanOrEqual(10);
  });

  for (let round = 1; round <= 3; round++) {
    it(`rodada ${round}: 30 compras simultâneas (serviço) em lotação 5 → 5 ok e 25 sold_out`, async () => {
      const eventId = await newPublishedEvent(5);
      const results: PurchaseResult[] = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          purchaseTicket(t.db, {
            eventId,
            // mistura aprovação e recusa; a recusa só chega depois (o worker não está no ar)
            cardNumber: i % 2 ? '4000000000000003' : '4000000000000004',
            buyerEmail: `c${i}@catraca.test`,
            channel: i % 3 ? 'web' : 'partner',
          }),
        ),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(5);
      expect(results.filter((r) => !r.ok && r.error === 'sold_out')).toHaveLength(25);
      expect(await occupied(eventId)).toBe(5);
      const { rows } = await t.db.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId]);
      expect(rows[0].n).toBe(5);
    });
  }

  it('rodada HTTP: 30 POST /events/:id/purchase simultâneos em lotação 5 → 5 × 303 e 25 × 409', async () => {
    const cookie = await login(t.app, SEED.participant.email, SEED_PASSWORD);
    const eventId = await newPublishedEvent(5);
    const responses = await Promise.all(
      Array.from({ length: 30 }, () =>
        postForm(t.app, `/events/${eventId}/purchase`, { cardNumber: '4000000000000001' }, cookie),
      ),
    );
    const codes = responses.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 303)).toHaveLength(5);
    expect(codes.filter((c) => c === 409)).toHaveLength(25);
    for (const r of responses.filter((x) => x.statusCode === 409)) expect(r.body).toContain('Ingressos esgotados');
    expect(await occupied(eventId)).toBe(5);
  });

  it('com o worker no ar e recusas liberando vagas, a ocupação nunca passa da lotação', async () => {
    const worker = startTestWorker(t.db);
    try {
      const eventId = await newPublishedEvent(5);
      for (let wave = 0; wave < 3; wave++) {
        await Promise.all(
          Array.from({ length: 30 }, (_, i) =>
            purchaseTicket(t.db, {
              eventId,
              cardNumber: i % 2 ? '4000000000000002' : '4000000000000001',
              buyerEmail: `w${wave}.${i}@catraca.test`,
              channel: 'web',
            }),
          ),
        );
        expect(await occupied(eventId)).toBeLessThanOrEqual(5);
      }
    } finally {
      await worker.stop();
    }
  });
});
