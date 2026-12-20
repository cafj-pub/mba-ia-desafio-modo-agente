/**
 * F03 — compra na vitrine, gateway e Meus ingressos.
 * Critérios: F03-AC1..AC5, AC7..AC9, XF-02, XF-03, XF-04 (AC6 em f03-concurrency.test.ts).
 * Gates: GATEWAY_DELAY_SCALE=0.01 (0001 ≈ 20–45 ms; 0003 ≈ 300–390 ms) e WORKER_POLL_MS=20.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toInputValue } from '../src/lib/dates.js';
import {
  getTicketByCode,
  getTicketById,
  listUserTickets,
  purchaseTicket,
  STATUS_LABEL,
  type TicketStatus,
} from '../src/purchases/service.js';
import { processDueAttempts, startGatewayWorker } from '../src/purchases/worker.js';
import {
  get,
  login,
  makeApp,
  postForm,
  resetDb,
  SEED,
  SEED_PASSWORD,
  sessionCookie,
  startTestWorker,
  stopTestWorkers,
  waitFor,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let A: string;
let P: string;

const DAY = 24 * 60 * 60 * 1000;
const CARD = {
  approveFast: '4000000000000001',
  declineFast: '4000000000000002',
  approveSlow: '4000000000000003',
  declineSlow: '4000000000000004',
  other: '4000000000009999',
};
const SOLD_OUT = 'Ingressos esgotados';
const INVALID_CARD = 'O número do cartão deve ter 16 dígitos';
const NOT_AVAILABLE = 'Evento não disponível';

function eventForm(over: Record<string, string> = {}) {
  return {
    name: 'Show da Catraca',
    venue: 'Teatro Central',
    startsAt: toInputValue(new Date(Date.now() + 30 * DAY)),
    capacity: '2',
    price: '100,00',
    ...over,
  };
}

/** Cria (e por padrão publica) evento como o organizador A, via UI de F02. */
async function createEvent(over: Record<string, string> = {}, publish = true): Promise<string> {
  const res = await postForm(t.app, '/org/events', eventForm(over), A);
  expect(res.statusCode).toBe(303);
  const id = /\/org\/events\/(evt_[a-z0-9]{10})$/.exec(res.headers.location as string)![1]!;
  if (publish) expect((await postForm(t.app, `/org/events/${id}/publish`, {}, A)).statusCode).toBe(303);
  return id;
}

let signupSeq = 0;
/** Participante recém-criado pelo cadastro de F01. */
async function signup(): Promise<{ cookie: string; email: string }> {
  const email = `novo${++signupSeq}.${Date.now()}@catraca.test`;
  const res = await postForm(t.app, '/signup', { name: `Novo ${signupSeq}`, email, password: 'segredo123' });
  expect(res.statusCode).toBe(303);
  return { cookie: sessionCookie(res)!, email };
}

function buy(eventId: string, cardNumber: string, cookie = P) {
  return postForm(t.app, `/events/${eventId}/purchase`, { cardNumber }, cookie);
}

async function countTickets(eventId?: string): Promise<number> {
  const { rows } = eventId
    ? await t.db.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId])
    : await t.db.query('SELECT count(*)::int AS n FROM tickets');
  return rows[0].n;
}

async function ticketsOf(eventId: string) {
  const { rows } = await t.db.query(
    'SELECT id, code, status, price_cents, user_id, buyer_email, channel FROM tickets WHERE event_id = $1 ORDER BY created_at',
    [eventId],
  );
  return rows;
}

async function statusOf(ticketId: string): Promise<TicketStatus> {
  return (await getTicketById(t.db, ticketId))!.status;
}

async function waitStatus(ticketId: string, status: TicketStatus, timeoutMs = 5000) {
  await waitFor(async () => (await statusOf(ticketId)) === status, timeoutMs);
}

async function userId(email: string): Promise<string> {
  const { rows } = await t.db.query('SELECT id FROM users WHERE email = $1', [email]);
  return rows[0].id;
}

beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetDb(t.db);
  A = await login(t.app, SEED.organizerA.email, SEED_PASSWORD);
  P = await login(t.app, SEED.participant.email, SEED_PASSWORD);
});
afterEach(async () => {
  await stopTestWorkers();
});

describe('F03-AC1 / XF-02: compra pela vitrine, ingresso pendente sem esperar o gateway', () => {
  it('participante recém-cadastrado compra, vê "pendente" e depois "confirmado"; outro não vê', async () => {
    const E = await createEvent({ capacity: '2', price: '100,00' });
    const p2 = await signup();
    const p3 = await signup();

    const page = await get(t.app, `/events/${E}`, p2.cookie);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Show da Catraca');
    expect(page.body).toContain('R$ 100,00');
    expect(page.body).toContain('name="cardNumber"');
    expect(page.body).toContain('Comprar');

    const started = Date.now();
    const res = await buy(E, CARD.approveFast, p2.cookie);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/my/tickets');

    const [ticket] = await ticketsOf(E);
    expect(ticket.status).toBe('pending');
    expect(ticket.channel).toBe('web');
    expect(ticket.buyer_email).toBe(p2.email);
    expect(ticket.user_id).toBe(await userId(p2.email));
    expect(ticket.price_cents).toBe(10000);
    expect(ticket.code).toMatch(/^[A-Z2-9]{8}$/);

    const mine = await get(t.app, '/my/tickets', p2.cookie);
    expect(mine.statusCode).toBe(200);
    expect(mine.body).toContain('Meus ingressos');
    expect(mine.body).toContain('Show da Catraca');
    expect(mine.body).toContain('pendente');
    expect(mine.body).toContain(ticket.code);

    startTestWorker(t.db);
    await waitStatus(ticket.id, 'confirmed');
    const after = await get(t.app, '/my/tickets', p2.cookie);
    expect(after.body).toContain('confirmado');
    expect(after.body).not.toContain('pendente');

    const other = await get(t.app, '/my/tickets', p3.cookie);
    expect(other.statusCode).toBe(200);
    expect(other.body).toContain('Você ainda não tem ingressos');
    expect(other.body).not.toContain(ticket.code);
    expect(other.body).not.toContain('Show da Catraca');
  });

  it('o número do cartão não é armazenado', async () => {
    const E = await createEvent();
    await buy(E, CARD.approveFast);
    const { rows } = await t.db.query(
      `SELECT count(*)::int AS n FROM (SELECT row_to_json(x)::text AS j FROM tickets x
         UNION ALL SELECT row_to_json(y)::text FROM payment_attempts y) s WHERE j LIKE $1`,
      [`%${CARD.approveFast}%`],
    );
    expect(rows[0].n).toBe(0);
  });
});

describe('F03-AC2: cartão sem exatamente 16 dígitos', () => {
  it('rejeita 123, 17 dígitos, letras e vazio com 422 e não cria ingresso', async () => {
    const E = await createEvent();
    for (const cardNumber of ['123', '40000000000000011', '400000000000000a', '', '4000 0000 0000 0001']) {
      const res = await buy(E, cardNumber);
      expect(res.statusCode, cardNumber).toBe(422);
      expect(res.body).toContain(INVALID_CARD);
    }
    expect(await countTickets()).toBe(0);
    const { rows } = await t.db.query('SELECT count(*)::int AS n FROM payment_attempts');
    expect(rows[0].n).toBe(0);
  });

  it('purchaseTicket valida o cartão internamente (antes de qualquer escrita)', async () => {
    const E = await createEvent();
    const r = await purchaseTicket(t.db, { eventId: E, cardNumber: '1234', buyerEmail: 'x@catraca.test', channel: 'partner' });
    expect(r).toEqual({ ok: false, error: 'invalid_card' });
    const missing = await purchaseTicket(t.db, { eventId: 'evt_inexistent', cardNumber: '12', buyerEmail: 'x@catraca.test', channel: 'web' });
    expect(missing).toEqual({ ok: false, error: 'invalid_card' });
    expect(await countTickets()).toBe(0);
  });
});

describe('F03-AC3 (R08): resposta do gateway pelo final do cartão', () => {
  it('0001 → confirmado; 0002 e 9999 → recusado; 0003 → confirmado e 0004 → recusado (mais tarde)', async () => {
    const E = await createEvent({ capacity: '10' });
    const ids: Record<string, string> = {};
    for (const [k, card] of Object.entries(CARD)) {
      const r = await purchaseTicket(t.db, { eventId: E, cardNumber: card, buyerEmail: 'p@catraca.test', channel: 'web' });
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.ticket.status).toBe('pending');
        ids[k] = r.ticket.id;
      }
    }
    startTestWorker(t.db);
    await waitStatus(ids.approveFast!, 'confirmed');
    await waitStatus(ids.declineFast!, 'declined');
    await waitStatus(ids.other!, 'declined');
    // as lentas ainda não responderam quando as rápidas já responderam
    expect(await statusOf(ids.approveSlow!)).toBe('pending');
    expect(await statusOf(ids.declineSlow!)).toBe('pending');
    await waitStatus(ids.approveSlow!, 'confirmed');
    await waitStatus(ids.declineSlow!, 'declined');
  });

  it('no modo padrão (escala 1) as respostas ficam agendadas em 2–4,5 s e 30–39 s', async () => {
    const E = await createEvent({ capacity: '10' });
    const expected: Array<[string, boolean, number, number]> = [
      [CARD.approveFast, true, 2000, 4500],
      [CARD.declineFast, false, 2000, 4500],
      [CARD.other, false, 2000, 4500],
      [CARD.approveSlow, true, 30000, 39000],
      [CARD.declineSlow, false, 30000, 39000],
    ];
    for (const [card, approve, min, max] of expected) {
      const before = Date.now();
      const r = await purchaseTicket(
        t.db,
        { eventId: E, cardNumber: card, buyerEmail: 'p@catraca.test', channel: 'web' },
        { delayScale: 1 },
      );
      const after = Date.now();
      expect(r.ok).toBe(true);
      const { rows } = await t.db.query('SELECT approve, respond_at FROM payment_attempts WHERE ticket_id = $1', [
        r.ok && r.ticket.id,
      ]);
      expect(rows[0].approve, card).toBe(approve);
      const at = (rows[0].respond_at as Date).getTime();
      expect(at - after, card).toBeGreaterThanOrEqual(min - 50);
      expect(at - before, card).toBeLessThanOrEqual(max + 50);
    }
  });

  it('resposta persistida: compra sem worker no ar é processada quando o worker sobe', async () => {
    const E = await createEvent();
    const r = await purchaseTicket(t.db, { eventId: E, cardNumber: CARD.approveFast, buyerEmail: 'p@catraca.test', channel: 'web' });
    expect(r.ok).toBe(true);
    await new Promise((res) => setTimeout(res, 100));
    expect(await statusOf(r.ok ? r.ticket.id : '')).toBe('pending');
    const w = startGatewayWorker(t.db, { pollMs: 20 });
    try {
      await waitStatus(r.ok ? r.ticket.id : '', 'confirmed');
    } finally {
      await w.stop();
    }
    const { rows } = await t.db.query('SELECT processed_at FROM payment_attempts');
    expect(rows[0].processed_at).not.toBeNull();
  });
});

describe('F03-AC4 (R05, R08): pendente ocupa vaga; recusa libera', () => {
  it('lotação 1: pendente esgota; após a recusa a vaga volta e outra compra é aceita', async () => {
    const E = await createEvent({ capacity: '1' });
    expect((await buy(E, CARD.declineFast)).statusCode).toBe(303);

    const page = await get(t.app, `/events/${E}`, P);
    expect(page.body).toContain(SOLD_OUT);
    expect(page.body).not.toContain('name="cardNumber"');
    expect((await buy(E, CARD.approveFast)).statusCode).toBe(409);

    const [declined] = await ticketsOf(E);
    startTestWorker(t.db);
    await waitStatus(declined.id, 'declined');

    const again = await get(t.app, `/events/${E}`, P);
    expect(again.body).not.toContain(SOLD_OUT);
    expect(again.body).toMatch(/data-field="availableSeats">1</);
    expect((await buy(E, CARD.approveFast)).statusCode).toBe(303);
  });
});

describe('F03-AC5 (R07): sem vaga → "Ingressos esgotados"', () => {
  it('página do evento e vitrine exibem "Ingressos esgotados"; POST → 409 sem criar ingresso', async () => {
    const E = await createEvent({ capacity: '2' });
    expect((await buy(E, CARD.approveSlow)).statusCode).toBe(303);
    expect((await buy(E, CARD.approveFast)).statusCode).toBe(303);

    const page = await get(t.app, `/events/${E}`, P);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(SOLD_OUT);
    expect(page.body).not.toContain('name="cardNumber"');
    expect(page.body).not.toContain(`action="/events/${E}/purchase"`);

    const showcase = await get(t.app, '/', P);
    expect(showcase.body).toContain(SOLD_OUT);

    const res = await buy(E, CARD.approveFast);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain(SOLD_OUT);
    expect(res.body).not.toContain('name="cardNumber"');
    expect(await countTickets(E)).toBe(2);

    const direct = await purchaseTicket(t.db, { eventId: E, cardNumber: CARD.approveFast, buyerEmail: 'x@catraca.test', channel: 'partner' });
    expect(direct).toEqual({ ok: false, error: 'sold_out' });
    expect(await countTickets(E)).toBe(2);
  });

  it('visitante também vê "Ingressos esgotados" no lugar do link de compra', async () => {
    const E = await createEvent({ capacity: '1' });
    await buy(E, CARD.approveFast);
    const page = await get(t.app, `/events/${E}`);
    expect(page.body).toContain(SOLD_OUT);
    expect(page.body).not.toContain('Entre para comprar');
  });
});

describe('F03-AC7 (R09): códigos únicos e Meus ingressos só do participante', () => {
  it('códigos únicos de 8 caracteres; consultas por id e por código; lista só do dono', async () => {
    const E = await createEvent({ capacity: '20' });
    const p2 = await signup();
    for (let i = 0; i < 6; i++) expect((await buy(E, CARD.approveFast, p2.cookie)).statusCode).toBe(303);
    for (let i = 0; i < 4; i++) expect((await buy(E, CARD.declineFast)).statusCode).toBe(303);

    const all = await ticketsOf(E);
    const codes = all.map((r) => r.code as string);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    const p2Id = await userId(p2.email);
    const mine = await listUserTickets(t.db, p2Id);
    expect(mine).toHaveLength(6);
    expect(mine.every((x) => x.userId === p2Id && x.eventName === 'Show da Catraca')).toBe(true);

    const page = await get(t.app, '/my/tickets', p2.cookie);
    const seedPage = await get(t.app, '/my/tickets', P);
    for (const row of all) {
      const isP2 = row.user_id === p2Id;
      expect(page.body.includes(row.code), row.code).toBe(isP2);
      expect(seedPage.body.includes(row.code), row.code).toBe(!isP2);
    }

    const one = all[0]!;
    const byId = await getTicketById(t.db, one.id);
    expect(byId).toMatchObject({ id: one.id, eventId: E, code: one.code, status: 'pending', priceCents: 10000, checkedInAt: null });
    expect(byId!.createdAt).toBeInstanceOf(Date);
    expect((await getTicketByCode(t.db, ` ${one.code.toLowerCase()} `))?.id).toBe(one.id);
    expect(await getTicketByCode(t.db, 'ZZZZZZZZ')).toBeNull();
    expect(await getTicketById(t.db, 'tkt_naoexiste')).toBeNull();
  });

  it('STATUS_LABEL tem os rótulos da UI', () => {
    expect(STATUS_LABEL).toEqual({
      pending: 'pendente',
      confirmed: 'confirmado',
      declined: 'recusado',
      cancelled: 'cancelado',
      refunded: 'estornado',
    });
  });

  it('Meus ingressos exige participante (visitante → login; organizador → 403)', async () => {
    const v = await get(t.app, '/my/tickets');
    expect(v.statusCode).toBe(302);
    expect(v.headers.location).toMatch(/^\/login\?next=/);
    expect((await get(t.app, '/my/tickets', A)).statusCode).toBe(403);
  });
});

describe('F03-AC8 (R11): resposta do gateway só altera ingresso pendente', () => {
  it('aprovação/recusa tardia não muda cancelado, estornado, recusado ou confirmado', async () => {
    const E = await createEvent({ capacity: '10' });
    const cases: Array<[TicketStatus, string]> = [
      ['cancelled', CARD.approveFast],
      ['refunded', CARD.approveFast],
      ['cancelled', CARD.declineFast],
      ['refunded', CARD.declineFast],
      ['declined', CARD.approveFast],
      ['confirmed', CARD.declineFast],
    ];
    const ids: Array<[string, TicketStatus]> = [];
    for (const [status, card] of cases) {
      const r = await purchaseTicket(
        t.db,
        { eventId: E, cardNumber: card, buyerEmail: 'p@catraca.test', channel: 'web' },
        { delayScale: 0 },
      );
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      await t.db.query('UPDATE tickets SET status = $2 WHERE id = $1', [r.ticket.id, status]);
      ids.push([r.ticket.id, status]);
    }
    expect(await processDueAttempts(t.db)).toBe(cases.length);
    for (const [id, status] of ids) expect(await statusOf(id)).toBe(status);
    const { rows } = await t.db.query('SELECT count(*)::int AS n FROM payment_attempts WHERE processed_at IS NULL');
    expect(rows[0].n).toBe(0);
  });

  it('a resposta é aplicada uma única vez', async () => {
    const E = await createEvent();
    const r = await purchaseTicket(t.db, { eventId: E, cardNumber: CARD.approveFast, buyerEmail: 'p@catraca.test', channel: 'web' }, { delayScale: 0 });
    expect(await processDueAttempts(t.db)).toBe(1);
    expect(await processDueAttempts(t.db)).toBe(0);
    expect(await statusOf(r.ok ? r.ticket.id : '')).toBe('confirmed');
  });
});

describe('F03-AC9: visitante que tenta comprar vai ao login', () => {
  it('POST deslogado → 302 /login?next=/events/:id; página mostra "Entre para comprar"', async () => {
    const E = await createEvent();
    const res = await postForm(t.app, `/events/${E}/purchase`, { cardNumber: CARD.approveFast });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/login?next=${encodeURIComponent(`/events/${E}`)}`);
    expect(await countTickets()).toBe(0);

    const page = await get(t.app, `/events/${E}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Entre para comprar');
    expect(page.body).toContain(`/login?next=${encodeURIComponent(`/events/${E}`)}`);
    expect(page.body).not.toContain('name="cardNumber"');

    // após o login, volta para a página do evento
    const loginRes = await postForm(t.app, '/login', {
      email: SEED.participant.email,
      password: SEED_PASSWORD,
      next: `/events/${E}`,
    });
    expect(loginRes.headers.location).toBe(`/events/${E}`);
  });

  it('organizador não compra (403, sem formulário)', async () => {
    const E = await createEvent();
    const page = await get(t.app, `/events/${E}`, A);
    expect(page.body).not.toContain('name="cardNumber"');
    expect((await buy(E, CARD.approveFast, A)).statusCode).toBe(403);
    expect(await countTickets()).toBe(0);
  });
});

describe('XF-03 (F03←F02): só evento publicado aceita compra', () => {
  it('rascunho, cancelado e inexistente → 404 "Evento não disponível" sem formulário nem ingresso', async () => {
    const draft = await createEvent({ name: 'Rascunho Secreto' }, false);
    const cancelled = await createEvent({ name: 'Cancelado Secreto' });
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [cancelled]);

    for (const id of [draft, cancelled, 'evt_inexistent']) {
      const page = await get(t.app, `/events/${id}`, P);
      expect(page.statusCode, id).toBe(404);
      expect(page.body).toContain(NOT_AVAILABLE);
      expect(page.body).not.toContain('name="cardNumber"');
      expect(page.body).not.toContain('Secreto');

      const res = await buy(id, CARD.approveFast);
      expect(res.statusCode, id).toBe(404);
      expect(res.body).toContain(NOT_AVAILABLE);

      const direct = await purchaseTicket(t.db, { eventId: id, cardNumber: CARD.approveFast, buyerEmail: 'x@catraca.test', channel: 'partner' });
      expect(direct).toEqual({ ok: false, error: 'event_not_available' });
    }
    expect(await countTickets()).toBe(0);
  });
});

describe('XF-04 (F03←F02): lotação e preço com compras da vitrine', () => {
  it('redução abaixo das ocupadas é rejeitada (pendentes contam); aumento é aceito', async () => {
    const E = await createEvent({ capacity: '2' });
    expect((await buy(E, CARD.approveSlow)).statusCode).toBe(303);
    expect((await buy(E, CARD.approveSlow)).statusCode).toBe(303);

    const down = await postForm(t.app, `/org/events/${E}/edit`, eventForm({ capacity: '1' }), A);
    expect(down.statusCode).toBe(422);
    expect(down.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');

    const up = await postForm(t.app, `/org/events/${E}/edit`, eventForm({ capacity: '3' }), A);
    expect(up.statusCode).toBe(303);
    expect((await buy(E, CARD.approveFast)).statusCode).toBe(303);
    expect(await countTickets(E)).toBe(3);
  });

  it('mudança de preço vale só para compras posteriores', async () => {
    const E = await createEvent({ capacity: '5', price: '100,00' });
    expect((await buy(E, CARD.approveFast)).statusCode).toBe(303);
    expect((await postForm(t.app, `/org/events/${E}/edit`, eventForm({ capacity: '5', price: '150,00' }), A)).statusCode).toBe(303);
    expect((await buy(E, CARD.approveFast)).statusCode).toBe(303);
    const rows = await ticketsOf(E);
    expect(rows.map((r) => r.price_cents)).toEqual([10000, 15000]);
  });
});

describe('worker do gateway', () => {
  it('stop() interrompe o processamento', async () => {
    const E = await createEvent();
    const w = startGatewayWorker(t.db, { pollMs: 10 });
    await w.stop();
    const r = await purchaseTicket(t.db, { eventId: E, cardNumber: CARD.approveFast, buyerEmail: 'p@catraca.test', channel: 'web' }, { delayScale: 0 });
    await new Promise((res) => setTimeout(res, 100));
    expect(await statusOf(r.ok ? r.ticket.id : '')).toBe('pending');
  });
});
