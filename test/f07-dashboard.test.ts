/**
 * F07 — Painel do evento (R12): F07-AC1..AC3, XF-15..XF-17.
 * Ingressos criados por `purchaseTicket` (F03) nos canais web e partner; check-in e cancelamento
 * (F05/F06, paralelas) simulados por SQL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createEvent, publishEvent } from '../src/events/service.js';
import { getDashboard } from '../src/dashboard/service.js';
import { purchaseTicket, type TicketChannel } from '../src/purchases/service.js';
import type { GatewayWorker } from '../src/purchases/worker.js';
import { get, login, makeApp, postForm, resetDb, SEED, SEED_PASSWORD, startTestWorker, waitFor, type TestApp } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const CARD = { approve: '4000000000000001', decline: '4000000000000002', slowApprove: '4000000000000003' };

let t: TestApp;
let worker: GatewayWorker;
let A: string;
let organizerA: string;

beforeAll(async () => {
  t = await makeApp();
  worker = startTestWorker(t.db);
});
afterAll(async () => {
  await worker.stop();
  await t.close();
});
beforeEach(async () => {
  await resetDb(t.db);
  A = await login(t.app, SEED.organizerA.email, SEED_PASSWORD);
  const { rows } = await t.db.query('SELECT id FROM users WHERE email = $1', [SEED.organizerA.email]);
  organizerA = rows[0].id;
});

async function newEvent(capacity: number, priceCents: number, name = 'Show do Painel'): Promise<string> {
  const event = await createEvent(t.db, organizerA, {
    name,
    venue: 'Bar do Teste',
    startsAt: new Date(Date.now() + 10 * DAY),
    capacity,
    priceCents,
  });
  expect(await publishEvent(t.db, organizerA, event.id)).toBe('ok');
  return event.id;
}

let seq = 0;
/** Compra; com `settle`, espera o gateway (worker) responder. 0003 fica pendente (atraso real de 30 s+). */
async function buy(eventId: string, card: string, channel: TicketChannel = 'web', settle = true): Promise<string> {
  const slow = card === CARD.slowApprove;
  const res = await purchaseTicket(
    t.db,
    { eventId, cardNumber: card, buyerEmail: `comprador${++seq}@catraca.test`, channel },
    slow ? { delayScale: 1 } : {},
  );
  if (!res.ok) throw new Error(`compra falhou: ${res.error}`);
  const id = res.ticket.id;
  if (settle && !slow) {
    await waitFor(async () => {
      const { rows } = await t.db.query('SELECT status FROM tickets WHERE id = $1', [id]);
      return rows[0].status !== 'pending';
    });
  }
  return id;
}

/** Lê os números do painel na página de gestão, como o contrato (grep por data-metric). */
async function panel(eventId: string, cookie = A): Promise<Record<string, string>> {
  const res = await get(t.app, `/org/events/${eventId}`, cookie);
  expect(res.statusCode).toBe(200);
  const out: Record<string, string> = {};
  for (const m of res.body.matchAll(/data-metric="([a-z]+)">([^<]*)</g)) out[m[1]!] = m[2]!;
  return out;
}

async function editEvent(eventId: string, capacity: number, price: string): Promise<void> {
  const d = new Date(Date.now() + 10 * DAY - 3 * 60 * 60 * 1000); // datetime-local em UTC−03:00
  const res = await postForm(
    t.app,
    `/org/events/${eventId}/edit`,
    { name: 'Show do Painel', venue: 'Bar do Teste', startsAt: d.toISOString().slice(0, 16), capacity, price },
    A,
  );
  expect(res.statusCode, res.body).toBeLessThan(400);
}

describe('F07-AC1 (R12): números do painel', () => {
  it('evento sem compras: seção "Painel" com os rótulos na ordem e zeros (C07.1)', async () => {
    const id = await newEvent(2, 10000);
    const res = await get(t.app, `/org/events/${id}`, A);
    expect(res.body).toContain('<section id="painel">');
    expect(res.body).toContain('<h2>Painel</h2>');
    const labels = [...res.body.matchAll(/<dt>([^<]+)<\/dt><dd data-metric/g)].map((m) => m[1]);
    expect(labels).toEqual(['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados']);
    expect(await panel(id)).toEqual({
      confirmed: '0',
      pending: '0',
      checkins: '0',
      available: '2',
      revenue: 'R$ 0,00',
      refunded: '0',
    });
  });

  it('compra pendente conta em Pendentes e ocupa vaga (C07.2)', async () => {
    const id = await newEvent(2, 10000);
    await buy(id, CARD.slowApprove);
    const p = await panel(id);
    expect(p).toMatchObject({ confirmed: '0', pending: '1', available: '1', revenue: 'R$ 0,00' });
  });

  it('check-in conta em Check-ins sem mudar Confirmados (C07.5)', async () => {
    const id = await newEvent(3, 10000);
    const t1 = await buy(id, CARD.approve);
    await buy(id, CARD.approve);
    expect(await panel(id)).toMatchObject({ confirmed: '2', checkins: '0' });
    await t.db.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [t1]);
    expect(await panel(id)).toMatchObject({ confirmed: '2', checkins: '1', available: '1', revenue: 'R$ 200,00' });
  });

  it('compras da API de parceiros contam como as da vitrine (C07.8)', async () => {
    const id = await newEvent(5, 10000);
    await buy(id, CARD.approve, 'web');
    await buy(id, CARD.approve, 'partner');
    await buy(id, CARD.slowApprove, 'partner');
    await buy(id, CARD.decline, 'partner');
    expect(await panel(id)).toEqual({
      confirmed: '2',
      pending: '1',
      checkins: '0',
      available: '2',
      revenue: 'R$ 200,00',
      refunded: '0',
    });
  });
});

describe('F07-AC2 / XF-17 (R03, R12): receita pelo preço de cada compra', () => {
  it('preço muda entre compras; recusada não conta; vagas acompanham a lotação (C07.3)', async () => {
    const id = await newEvent(2, 10000);
    await buy(id, CARD.approve);
    await editEvent(id, 3, '150,00');
    await buy(id, CARD.approve);
    await buy(id, CARD.decline);
    const { rows } = await t.db.query(
      `SELECT status, price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at`,
      [id],
    );
    expect(rows.map((r) => [r.status, r.price_cents])).toEqual([
      ['confirmed', 10000],
      ['confirmed', 15000],
      ['declined', 15000],
    ]);
    expect(await panel(id)).toEqual({
      confirmed: '2',
      pending: '0',
      checkins: '0',
      available: '1',
      revenue: 'R$ 250,00',
      refunded: '0',
    });
  });

  it('cenário do fluxo: 100 + 100 + 150 = "R$ 350,00" (C07.4)', async () => {
    const id = await newEvent(3, 10000);
    await buy(id, CARD.approve, 'web');
    await buy(id, CARD.approve, 'partner');
    await editEvent(id, 3, '150');
    await buy(id, CARD.approve, 'web');
    expect(await panel(id)).toMatchObject({ confirmed: '3', available: '0', revenue: 'R$ 350,00' });
  });
});

describe('XF-16 (R03, R05): Vagas disponíveis acompanham a lotação', () => {
  it('aumentar a lotação sem compras novas aumenta as vagas na mesma quantidade (C07.7)', async () => {
    const id = await newEvent(2, 10000);
    await buy(id, CARD.approve);
    expect((await panel(id)).available).toBe('1');
    await editEvent(id, 5, '100,00');
    expect((await panel(id)).available).toBe('4');
  });
});

describe('F07-AC3 (R05, R12): evento cancelado', () => {
  it('1 confirmado (com check-in) e 1 pendente → zeros, vagas 0, receita 0, Estornados 1 (C07.6)', async () => {
    const id = await newEvent(5, 10000);
    const confirmed = await buy(id, CARD.approve);
    await t.db.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [confirmed]);
    await buy(id, CARD.slowApprove);
    expect(await panel(id)).toMatchObject({ confirmed: '1', pending: '1', checkins: '1', available: '3' });

    // simula F06: evento cancelado, confirmados estornados, pendentes cancelados
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    await t.db.query(`UPDATE tickets SET status = 'refunded' WHERE event_id = $1 AND status = 'confirmed'`, [id]);
    await t.db.query(`UPDATE tickets SET status = 'cancelled' WHERE event_id = $1 AND status = 'pending'`, [id]);

    expect(await panel(id)).toEqual({
      confirmed: '0',
      pending: '0',
      checkins: '0',
      available: '0',
      revenue: 'R$ 0,00',
      refunded: '1',
    });
  });

  it('getDashboard: evento cancelado → vagas 0 mesmo com lotação sobrando', async () => {
    const id = await newEvent(5, 10000);
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    const d = await getDashboard(t.db, { id, status: 'cancelled', capacity: 5 });
    expect(d).toEqual({ confirmed: 0, pending: 0, checkins: 0, available: 0, revenueCents: 0, refunded: 0 });
  });
});

describe('XF-15 (R13): só o dono vê o painel', () => {
  it('B → 404, participante → 403, deslogado → 302, sem números nem nome do evento (C07.9)', async () => {
    const id = await newEvent(5, 10000, 'Evento Secreto do A');
    await buy(id, CARD.approve);
    const B = await login(t.app, SEED.organizerB.email, SEED_PASSWORD);
    const P = await login(t.app, SEED.participant.email, SEED_PASSWORD);
    const cases: [string | undefined, number][] = [
      [B, 404],
      [P, 403],
      [undefined, 302],
    ];
    for (const [cookie, status] of cases) {
      const res = await get(t.app, `/org/events/${id}`, cookie);
      expect(res.statusCode).toBe(status);
      expect(res.body).not.toContain('data-metric');
      expect(res.body).not.toContain('Painel');
      expect(res.body).not.toContain('Evento Secreto do A');
      expect(res.body).not.toContain('R$ 100,00');
    }
  });
});
