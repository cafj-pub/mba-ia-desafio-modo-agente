/**
 * F04 — API de parceiros. Critérios: F04-AC1..AC6, XF-05..XF-08.
 * Gates: GATEWAY_DELAY_SCALE=0.01 (0001 ≈ 20–45 ms; 0004 ≈ 300–390 ms) e WORKER_POLL_MS=20.
 */
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toInputValue } from '../src/lib/dates.js';
import {
  get,
  login,
  makeApp,
  postForm,
  resetDb,
  SEED,
  SEED_PASSWORD,
  startTestWorker,
  stopTestWorkers,
  waitFor,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let A: string;

const KEY = 'catraca-parceiro-dev'; // chave documentada no README
const DAY = 24 * 60 * 60 * 1000;
const CARD = { approve: '4000000000000001', declineFast: '4000000000000002', declineSlow: '4000000000000004' };
const SOLD_OUT = 'Ingressos esgotados';

type Body = Record<string, unknown>;

function api(
  method: 'GET' | 'POST',
  url: string,
  opts: { key?: string | null; body?: unknown; raw?: string; contentType?: string } = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {};
  const key = opts.key === undefined ? KEY : opts.key;
  if (key !== null) headers['x-api-key'] = key;
  let payload: string | undefined;
  if (opts.raw !== undefined) payload = opts.raw;
  else if (opts.body !== undefined) payload = JSON.stringify(opts.body);
  if (payload !== undefined) headers['content-type'] = opts.contentType ?? 'application/json';
  return t.app.inject({ method, url: `/api/partner${url}`, headers, payload });
}

const listEvents = (key?: string | null) => api('GET', '/events', { key });
const buy = (eventId: string, body: unknown, key?: string | null) =>
  api('POST', `/events/${eventId}/purchases`, { body, key });
const valid = (n = 0, card = CARD.approve) => ({ buyerEmail: `p${n}@example.com`, cardNumber: card });

function expectJson(res: LightMyRequestResponse, status: number, body?: Body) {
  expect(res.statusCode).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  if (body) expect(res.json()).toEqual(body);
}

function eventForm(over: Record<string, string> = {}) {
  return {
    name: 'Show da API',
    venue: 'Teatro Central',
    startsAt: toInputValue(new Date(Date.now() + 30 * DAY)),
    capacity: '2',
    price: '100,00',
    ...over,
  };
}

/** Cria (e por padrão publica) evento como o organizador A da seed, pela UI de F02. */
async function createEvent(over: Record<string, string> = {}, publish = true): Promise<string> {
  const res = await postForm(t.app, '/org/events', eventForm(over), A);
  expect(res.statusCode).toBe(303);
  const id = /\/org\/events\/(evt_[a-z0-9]{10})$/.exec(res.headers.location as string)![1]!;
  if (publish) await publish_(id);
  return id;
}
async function publish_(id: string) {
  expect((await postForm(t.app, `/org/events/${id}/publish`, {}, A)).statusCode).toBe(303);
}

async function seatsOf(eventId: string): Promise<number | undefined> {
  const res = await listEvents();
  return (res.json() as Body[]).find((e) => e.id === eventId)?.availableSeats as number | undefined;
}

async function statusOf(ticketId: string): Promise<string> {
  return (await api('GET', `/tickets/${ticketId}`)).json().status;
}

beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await stopTestWorkers();
  await resetDb(t.db);
  A = await login(t.app, SEED.organizerA.email, SEED_PASSWORD);
});

describe('F04-AC1 / XF-06: GET /api/partner/events', () => {
  it('rascunho fica fora; publicado aparece com id, name, startsAt ISO -03:00, priceCents e availableSeats', async () => {
    const e1 = await createEvent({ name: 'E1', capacity: '2', price: '100,00', startsAt: '2027-03-05T21:00' }, false);
    let res = await listEvents();
    expectJson(res, 200);
    expect(Array.isArray(res.json())).toBe(true);
    expect((res.json() as Body[]).some((e) => e.id === e1)).toBe(false);

    await publish_(e1);
    res = await listEvents();
    expectJson(res, 200);
    const item = (res.json() as Body[]).find((e) => e.id === e1);
    expect(item).toEqual({
      id: e1,
      name: 'E1',
      startsAt: '2027-03-05T21:00:00-03:00',
      priceCents: 10000,
      availableSeats: 2,
    });
    expect(typeof item!.id).toBe('string');
  });

  it('evento cancelado não aparece', async () => {
    const e = await createEvent();
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [e]);
    expect((await listEvents()).json()).toEqual([]);
  });
});

describe('F04-AC2 / XF-05: POST /api/partner/events/:id/purchases', () => {
  it('compra válida em evento do organizador A da seed → 202 {ticketId, code, status:"pending"} e ocupa vaga', async () => {
    const e = await createEvent({ capacity: '2' });
    const res = await buy(e, valid(1, CARD.declineSlow));
    expectJson(res, 202);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['code', 'status', 'ticketId']);
    expect(body.status).toBe('pending');
    expect(body.ticketId).toMatch(/^tkt_[a-z0-9]{10}$/);
    expect(body.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(await seatsOf(e)).toBe(1);

    const { rows } = await t.db.query('SELECT channel, buyer_email, user_id FROM tickets WHERE id = $1', [body.ticketId]);
    expect(rows[0]).toEqual({ channel: 'partner', buyer_email: 'p1@example.com', user_id: null });
  });
});

describe('F04-AC3: ordem e corpos de erro da compra', () => {
  it('corpo inválido → 422 invalid_request (cartão curto, sem e-mail, e-mail mal formado, JSON malformado, etc.)', async () => {
    const e = await createEvent();
    const bad: unknown[] = [
      { buyerEmail: 'a@example.com', cardNumber: '123' },
      { cardNumber: CARD.approve },
      { buyerEmail: 'x', cardNumber: CARD.approve },
      { buyerEmail: 'a@example.com' },
      { buyerEmail: 'a@example.com', cardNumber: 4000000000000001 },
      { buyerEmail: 'a@example.com', cardNumber: '40000000000000011' },
      { buyerEmail: 'a@example.com', cardNumber: '4000 0000 0000 0001' },
      [],
      'texto',
      null,
    ];
    for (const body of bad) expectJson(await buy(e, body), 422, { error: 'invalid_request' });

    expectJson(await api('POST', `/events/${e}/purchases`, { raw: '{"buyerEmail":' }), 422, { error: 'invalid_request' });
    expectJson(await api('POST', `/events/${e}/purchases`, { raw: '' }), 422, { error: 'invalid_request' });
    expectJson(await api('POST', `/events/${e}/purchases`), 422, { error: 'invalid_request' });
    expectJson(
      await api('POST', `/events/${e}/purchases`, { raw: '<x/>', contentType: 'application/xml' }),
      422,
      { error: 'invalid_request' },
    );
    expect(await seatsOf(e)).toBe(2);
  });

  it('corpo inválido em evento inexistente → 422 (validação antes do evento)', async () => {
    expectJson(await buy('evt_naoexiste', { buyerEmail: 'x', cardNumber: '123' }), 422, { error: 'invalid_request' });
    expectJson(await api('POST', '/events/evt_naoexiste/purchases', { raw: '{oops' }), 422, {
      error: 'invalid_request',
    });
  });

  it('evento inexistente, rascunho ou cancelado → 404 event_not_available', async () => {
    expectJson(await buy('evt_naoexiste', valid()), 404, { error: 'event_not_available' });
    const draft = await createEvent({}, false);
    expectJson(await buy(draft, valid()), 404, { error: 'event_not_available' });
    const cancelled = await createEvent();
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [cancelled]);
    expectJson(await buy(cancelled, valid()), 404, { error: 'event_not_available' });
    const { rows } = await t.db.query('SELECT count(*)::int AS n FROM tickets');
    expect(rows[0].n).toBe(0);
  });

  it('lotado → 409 sold_out; corpo inválido em evento lotado continua 422', async () => {
    const e = await createEvent({ capacity: '1' });
    expectJson(await buy(e, valid(1)), 202);
    expectJson(await buy(e, valid(2)), 409, { error: 'sold_out' });
    expectJson(await buy(e, { buyerEmail: 'x', cardNumber: CARD.approve }), 422, { error: 'invalid_request' });
  });
});

describe('F04-AC4 / XF-08: GET /api/partner/tickets/:id', () => {
  it('200 com exatamente ticketId, code, eventId, status, checkedIn', async () => {
    const e = await createEvent();
    const { ticketId, code } = (await buy(e, valid(1, CARD.declineSlow))).json();
    const res = await api('GET', `/tickets/${ticketId}`);
    expectJson(res, 200, { ticketId, code, eventId: e, status: 'pending', checkedIn: false });

    await t.db.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [ticketId]);
    expect((await api('GET', `/tickets/${ticketId}`)).json().checkedIn).toBe(true);
  });

  it('inexistente → 404 ticket_not_found', async () => {
    expectJson(await api('GET', '/tickets/tkt_naoexiste'), 404, { error: 'ticket_not_found' });
  });

  it('XF-08: consulta ingresso comprado na vitrine (canal web)', async () => {
    const e = await createEvent();
    const P = await login(t.app, SEED.participant.email, SEED_PASSWORD);
    expect((await postForm(t.app, `/events/${e}/purchase`, { cardNumber: CARD.declineSlow }, P)).statusCode).toBe(303);
    const { rows } = await t.db.query(`SELECT id, code FROM tickets WHERE channel = 'web' AND event_id = $1`, [e]);
    expect(rows).toHaveLength(1);
    expectJson(await api('GET', `/tickets/${rows[0].id}`), 200, {
      ticketId: rows[0].id,
      code: rows[0].code,
      eventId: e,
      status: 'pending',
      checkedIn: false,
    });
  });
});

describe('F04-AC5: X-Api-Key obrigatória (401 antes de qualquer validação)', () => {
  for (const [label, key] of [
    ['sem header', null],
    ['chave errada', 'errada'],
    ['chave vazia', ''],
    ['chave com prefixo certo', `${KEY}x`],
  ] as const) {
    it(`${label} → 401 nas três rotas, inclusive com corpo inválido e evento inexistente`, async () => {
      const e = await createEvent();
      const { ticketId } = (await buy(e, valid())).json();
      const unauthorized = { error: 'unauthorized' };
      expectJson(await listEvents(key), 401, unauthorized);
      expectJson(await buy(e, valid(), key), 401, unauthorized);
      expectJson(await buy(e, { buyerEmail: 'x' }, key), 401, unauthorized);
      expectJson(await buy('evt_naoexiste', valid(), key), 401, unauthorized);
      expectJson(await api('POST', `/events/${e}/purchases`, { key, raw: '{malformado' }), 401, unauthorized);
      expectJson(await api('GET', `/tickets/${ticketId}`, { key }), 401, unauthorized);
      expectJson(await api('GET', '/tickets/tkt_naoexiste', { key }), 401, unauthorized);
      expectJson(await api('GET', '/rota-inexistente', { key }), 401, unauthorized);
      const { rows } = await t.db.query('SELECT count(*)::int AS n FROM tickets');
      expect(rows[0].n).toBe(1);
    });
  }

  it('rota inexistente sob /api/partner com chave → 404 JSON', async () => {
    expectJson(await api('GET', '/nada'), 404, { error: 'not_found' });
  });
});

describe('F04-AC6 (R07): rajadas de 30 compras simultâneas pela API', () => {
  for (let round = 1; round <= 2; round++) {
    it(`rodada ${round}: evento novo de lotação 5 → exatamente 5 × 202 e 25 × 409`, async () => {
      const e = await createEvent({ capacity: '5', name: `Rajada ${round}` });
      const responses = await Promise.all(Array.from({ length: 30 }, (_, i) => buy(e, valid(i))));
      const codes = responses.map((r) => r.statusCode);
      expect(codes.filter((c) => c === 202)).toHaveLength(5);
      expect(codes.filter((c) => c === 409)).toHaveLength(25);
      for (const r of responses.filter((r) => r.statusCode === 409)) expect(r.json()).toEqual({ error: 'sold_out' });
      const { rows } = await t.db.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [e]);
      expect(rows[0].n).toBe(5);
      expect(await seatsOf(e)).toBe(0);
    });
  }
});

describe('XF-07: a API usa o mesmo serviço de compra de F03', () => {
  it('ocupa vaga; recusa do gateway libera; aprovação confirma; vitrine mostra "Ingressos esgotados"', async () => {
    const e = await createEvent({ capacity: '2' });
    const declined = (await buy(e, valid(1, CARD.declineSlow))).json().ticketId;
    expect(await seatsOf(e)).toBe(1);
    const confirmed = (await buy(e, valid(2, CARD.approve))).json().ticketId;
    expect(await seatsOf(e)).toBe(0);
    expectJson(await buy(e, valid(3)), 409, { error: 'sold_out' });

    const showcase = await get(t.app, '/');
    expect(showcase.body).toContain(SOLD_OUT);
    const page = await get(t.app, `/events/${e}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(SOLD_OUT);

    startTestWorker(t.db);
    await waitFor(async () => (await statusOf(confirmed)) === 'confirmed');
    await waitFor(async () => (await statusOf(declined)) === 'declined');
    expect(await seatsOf(e)).toBe(1);
    expectJson(await buy(e, valid(4)), 202);
  });

  it('recusa rápida (0002) vira declined e devolve a vaga', async () => {
    const e = await createEvent({ capacity: '1' });
    const id = (await buy(e, valid(1, CARD.declineFast))).json().ticketId;
    expect(await seatsOf(e)).toBe(0);
    startTestWorker(t.db);
    await waitFor(async () => (await statusOf(id)) === 'declined');
    expect(await seatsOf(e)).toBe(1);
  });
});
