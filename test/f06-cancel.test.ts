/**
 * F06 — cancelamento de evento.
 * Critérios: F06-AC1..AC4, XF-12 (F01), XF-13 (F02), XF-14 (F03).
 * Gates: GATEWAY_DELAY_SCALE=0.01 (0001 ≈ 20–45 ms; 0003 ≈ 300–390 ms) e WORKER_POLL_MS=20.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cancelEvent, CANCEL_MSG } from '../src/cancellation/service.js';
import { renderCancelSection } from '../src/cancellation/section.js';
import { availableSeats, getOwnedEvent, getPublicEvent, listPublicEvents, occupiedSeats } from '../src/events/service.js';
import { toInputValue } from '../src/lib/dates.js';
import { getTicketById, purchaseTicket, type TicketStatus } from '../src/purchases/service.js';
import { processDueAttempts } from '../src/purchases/worker.js';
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
let B: string;
let P: string;
let aId: string;

const DAY = 24 * 60 * 60 * 1000;
const CARD = {
  approveFast: '4000000000000001',
  declineFast: '4000000000000002',
  approveSlow: '4000000000000003',
  declineSlow: '4000000000000004',
};
const NOT_FOUND = 'Evento não encontrado';
const NOT_AVAILABLE = 'Evento não disponível';

function eventForm(over: Record<string, string> = {}) {
  return {
    name: 'Show Cancelável',
    venue: 'Teatro Central',
    startsAt: toInputValue(new Date(Date.now() + 30 * DAY)),
    capacity: '5',
    price: '50,00',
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
async function signup(): Promise<string> {
  const email = `f06.${++signupSeq}.${Date.now()}@catraca.test`;
  const res = await postForm(t.app, '/signup', { name: `P ${signupSeq}`, email, password: 'segredo123' });
  expect(res.statusCode).toBe(303);
  return sessionCookie(res)!;
}

/** Compra pela vitrine (F03) e devolve o id do ingresso criado. */
async function buy(eventId: string, cardNumber: string, cookie = P): Promise<string> {
  const res = await postForm(t.app, `/events/${eventId}/purchase`, { cardNumber }, cookie);
  expect(res.statusCode).toBe(303);
  const { rows } = await t.db.query('SELECT id FROM tickets WHERE event_id = $1 ORDER BY created_at DESC LIMIT 1', [eventId]);
  return rows[0].id;
}

async function statusOf(ticketId: string): Promise<TicketStatus> {
  return (await getTicketById(t.db, ticketId))!.status;
}

async function eventStatus(id: string): Promise<string> {
  const { rows } = await t.db.query('SELECT status FROM events WHERE id = $1', [id]);
  return rows[0].status;
}

function cancel(id: string, cookie = A) {
  return postForm(t.app, `/org/events/${id}/cancel`, {}, cookie);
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
  B = await login(t.app, SEED.organizerB.email, SEED_PASSWORD);
  P = await login(t.app, SEED.participant.email, SEED_PASSWORD);
  const { rows } = await t.db.query('SELECT id FROM users WHERE email = $1', [SEED.organizerA.email]);
  aId = rows[0].id;
});
afterEach(async () => {
  await stopTestWorkers();
});

describe('F06-AC1: cancelar evento publicado pela página de gestão', () => {
  it('evento publicado mostra a seção com aviso e botão "Cancelar evento"', async () => {
    const E = await createEvent();
    const page = await get(t.app, `/org/events/${E}`, A);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('id="cancelamento"');
    expect(page.body).toContain(`action="/org/events/${E}/cancel"`);
    expect(page.body).toContain('Cancelar evento</button>');
    expect(page.body).toContain('irreversível');
  });

  it('rascunho não mostra o botão; POST → 409 "Só eventos publicados podem ser cancelados" e continua rascunho', async () => {
    const D = await createEvent({}, false);
    const page = await get(t.app, `/org/events/${D}`, A);
    expect(page.body).not.toContain('Cancelar evento</button>');

    const res = await cancel(D);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain(CANCEL_MSG.notPublished);
    expect(res.body).toContain('Só eventos publicados podem ser cancelados');
    expect(res.body).toContain('data-field="status">rascunho');
    expect(await eventStatus(D)).toBe('draft');
  });

  it('cancelar → 303 para a gestão; evento cancelado com cancelled_at', async () => {
    const E = await createEvent();
    const res = await cancel(E);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/org/events/${E}`);
    const { rows } = await t.db.query('SELECT status, cancelled_at FROM events WHERE id = $1', [E]);
    expect(rows[0].status).toBe('cancelled');
    expect(rows[0].cancelled_at).toBeInstanceOf(Date);
  });

  it('visitante → login; participante → 403; sem efeito', async () => {
    const E = await createEvent();
    const anon = await postForm(t.app, `/org/events/${E}/cancel`, {});
    expect(anon.statusCode).toBe(302);
    expect(anon.headers.location).toMatch(/^\/login/);
    expect((await cancel(E, P)).statusCode).toBe(403);
    expect(await eventStatus(E)).toBe('published');
  });
});

describe('F06-AC2 / XF-13: irreversível; F02 rejeita edição e publicação após o cancelamento', () => {
  it('gestão sem edição, com "Evento cancelado em …"; edit/publish → 409; cancelar de novo → 409 "Evento já cancelado"', async () => {
    const E = await createEvent({ name: 'Festival Irreversível' });
    expect((await cancel(E)).statusCode).toBe(303);

    const page = await get(t.app, `/org/events/${E}`, A);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Evento cancelado');
    expect(page.body).toMatch(/Evento cancelado em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    expect(page.body).not.toContain(`action="/org/events/${E}/edit"`);
    expect(page.body).not.toContain(`action="/org/events/${E}/publish"`);
    expect(page.body).not.toContain('Cancelar evento</button>');

    const edit = await postForm(t.app, `/org/events/${E}/edit`, eventForm({ name: 'Reaberto' }), A);
    expect(edit.statusCode).toBe(409);
    expect(edit.body).toContain('Evento cancelado não pode ser editado');
    const pub = await postForm(t.app, `/org/events/${E}/publish`, {}, A);
    expect(pub.statusCode).toBe(409);
    expect(pub.body).toContain('Evento cancelado não pode ser publicado');

    const again = await cancel(E);
    expect(again.statusCode).toBe(409);
    expect(again.body).toContain('Evento já cancelado');
    expect(again.body).not.toContain(`action="/org/events/${E}/edit"`);

    const { rows } = await t.db.query('SELECT name, status FROM events WHERE id = $1', [E]);
    expect(rows[0]).toEqual({ name: 'Festival Irreversível', status: 'cancelled' });
  });

  it('serviço: already_cancelled / not_published / not_found', async () => {
    const E = await createEvent();
    const D = await createEvent({}, false);
    expect((await cancelEvent(t.db, aId, E)).ok).toBe(true);
    expect(await cancelEvent(t.db, aId, E)).toMatchObject({ ok: false, reason: 'already_cancelled' });
    expect(await cancelEvent(t.db, aId, D)).toMatchObject({ ok: false, reason: 'not_published' });
    expect(await cancelEvent(t.db, aId, 'evt_inexistent')).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('XF-12 (F06←F01, R13): organizador B não cancela evento de A', () => {
  it('B → 404 genérico sem dados; evento continua publicado e ingressos intactos', async () => {
    const E = await createEvent({ name: 'Evento Secreto de A' });
    const tk = await buy(E, CARD.approveFast);
    const res = await cancel(E, B);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain(NOT_FOUND);
    expect(res.body).not.toContain('Evento Secreto de A');
    expect(await eventStatus(E)).toBe('published');
    expect(await statusOf(tk)).toBe('pending');

    const missing = await cancel('evt_inexistent', A);
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain(NOT_FOUND);
  });
});

describe('F06-AC3 / XF-14 (F06←F03): transição dos ingressos e resposta tardia do gateway', () => {
  it('confirmado → estornado, pendente → cancelado, recusado intacto — imediatamente, na mesma transação', async () => {
    const E = await createEvent();
    const confirmed = await buy(E, CARD.approveFast);
    const declined = await buy(E, CARD.declineFast);
    startTestWorker(t.db);
    await waitFor(async () => (await statusOf(confirmed)) === 'confirmed' && (await statusOf(declined)) === 'declined');
    await stopTestWorkers();
    const pending = await buy(E, CARD.approveSlow);
    expect(await statusOf(pending)).toBe('pending');

    expect((await cancel(E)).statusCode).toBe(303);
    // Sem esperar nada: a transição é síncrona.
    expect(await statusOf(confirmed)).toBe('refunded');
    expect(await statusOf(pending)).toBe('cancelled');
    expect(await statusOf(declined)).toBe('declined');

    const mine = await get(t.app, '/my/tickets', P);
    expect(mine.body).toContain('estornado');
    expect(mine.body).toContain('cancelado');
    expect(mine.body).toContain('recusado');
  });

  it('cartão final 0003 cancelado: a aprovação tardia do gateway é processada sem mudar o status', async () => {
    const E = await createEvent();
    const slow = await buy(E, CARD.approveSlow);
    const slowDecline = await buy(E, CARD.declineSlow);
    const res = await cancel(E);
    expect(res.statusCode).toBe(303);
    expect(await statusOf(slow)).toBe('cancelled');
    expect(await statusOf(slowDecline)).toBe('cancelled');

    startTestWorker(t.db);
    await waitFor(async () => {
      const { rows } = await t.db.query(
        'SELECT count(*)::int AS n FROM payment_attempts WHERE ticket_id = ANY($1) AND processed_at IS NOT NULL',
        [[slow, slowDecline]],
      );
      return rows[0].n === 2;
    }, 5000);
    // As tentativas continuam registradas (F06 não as apaga) e foram processadas sem efeito.
    expect(await statusOf(slow)).toBe('cancelled');
    expect(await statusOf(slowDecline)).toBe('cancelled');
  });

  it('corrida: worker confirmando o ingresso no instante do cancelamento → o ingresso termina estornado', async () => {
    const E = await createEvent();
    const tk = await buy(E, CARD.approveSlow);
    // Simula o worker de F03 no meio da sua transação curta: confirmou o ingresso e ainda não commitou.
    const worker = await t.db.connect();
    try {
      await worker.query('BEGIN');
      await worker.query('SELECT id FROM payment_attempts WHERE ticket_id = $1 FOR UPDATE', [tk]);
      await worker.query(`UPDATE tickets SET status = 'confirmed', updated_at = now() WHERE id = $1 AND status = 'pending'`, [tk]);

      let settled = false;
      const pendingCancel = cancelEvent(t.db, aId, E).finally(() => {
        settled = true;
      });
      await new Promise((r) => setTimeout(r, 200));
      expect(settled).toBe(false); // espera a trava do ingresso (o worker nunca trava o evento: sem deadlock)

      await worker.query('UPDATE payment_attempts SET processed_at = now() WHERE ticket_id = $1', [tk]);
      await worker.query('COMMIT');
      const result = await pendingCancel;
      expect(result).toMatchObject({ ok: true, refunded: 1, cancelled: 0 });
    } finally {
      worker.release();
    }
    expect(await statusOf(tk)).toBe('refunded');
    expect(await eventStatus(E)).toBe('cancelled');
  });

  it('cancelamento concorrente com compras e o worker no ar: sem deadlock, nada fica pendente/confirmado', async () => {
    const E = await createEvent({ capacity: '20' });
    for (let i = 0; i < 4; i++) await buy(E, CARD.approveFast);
    startTestWorker(t.db, 5);
    const buyers = await Promise.all(Array.from({ length: 6 }, () => signup()));
    const purchases = buyers.map((c, i) =>
      postForm(t.app, `/events/${E}/purchase`, { cardNumber: i % 2 ? CARD.approveFast : CARD.approveSlow }, c),
    );
    const [cancelRes, ...buyRes] = await Promise.all([cancel(E), ...purchases]);
    expect(cancelRes.statusCode).toBe(303);
    for (const r of buyRes) expect([303, 404]).toContain(r.statusCode);

    // Espera todas as respostas do gateway serem processadas e confere que nenhuma alterou o resultado.
    await waitFor(async () => {
      const { rows } = await t.db.query('SELECT count(*)::int AS n FROM payment_attempts WHERE processed_at IS NULL');
      return rows[0].n === 0;
    }, 5000);
    await processDueAttempts(t.db);
    const { rows } = await t.db.query(
      `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [E],
    );
    expect(rows[0].n).toBe(0);
  });

  it('compra pela vitrine e pelo serviço após o cancelamento → "Evento não disponível" / event_not_available', async () => {
    const E = await createEvent();
    expect((await cancel(E)).statusCode).toBe(303);
    const page = await get(t.app, `/events/${E}`, P);
    expect(page.statusCode).toBe(404);
    expect(page.body).toContain(NOT_AVAILABLE);
    const res = await postForm(t.app, `/events/${E}/purchase`, { cardNumber: CARD.approveFast }, P);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain(NOT_AVAILABLE);
    const r = await purchaseTicket(t.db, { eventId: E, cardNumber: CARD.approveFast, buyerEmail: 'p@catraca.test', channel: 'partner' });
    expect(r).toEqual({ ok: false, error: 'event_not_available' });
    const { rows } = await t.db.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [E]);
    expect(rows[0].n).toBe(0);
  });
});

describe('F06-AC4 / XF-13: 0 vagas e fora da vitrine', () => {
  it('sai da vitrine (GET /) e de listPublicEvents/getPublicEvent; vagas = 0', async () => {
    const E = await createEvent({ name: 'Some da Vitrine', capacity: '5' });
    await buy(E, CARD.approveFast);
    const before = await get(t.app, '/');
    expect(before.body).toContain('Some da Vitrine');

    expect((await cancel(E)).statusCode).toBe(303);
    expect((await get(t.app, '/')).body).not.toContain('Some da Vitrine');
    expect((await get(t.app, '/', P)).body).not.toContain('Some da Vitrine');
    expect((await listPublicEvents(t.db)).map((e) => e.id)).not.toContain(E);
    expect(await getPublicEvent(t.db, E)).toBeNull();

    const event = (await getOwnedEvent(t.db, aId, E))!;
    expect(event.status).toBe('cancelled');
    expect(await occupiedSeats(t.db, E)).toBe(0);
    expect(availableSeats(event, await occupiedSeats(t.db, E))).toBe(0);
  });

  it('seção: publicado → botão; cancelado → "Evento cancelado em"; rascunho → vazio', async () => {
    const E = await createEvent();
    const D = await createEvent({}, false);
    const pub = (await getOwnedEvent(t.db, aId, E))!;
    expect(await renderCancelSection({ db: t.db, event: pub, user: null })).toContain('Cancelar evento');
    expect(await renderCancelSection({ db: t.db, event: (await getOwnedEvent(t.db, aId, D))!, user: null })).toBe('');
    await cancelEvent(t.db, aId, E);
    const html = await renderCancelSection({ db: t.db, event: (await getOwnedEvent(t.db, aId, E))!, user: null });
    expect(html).toMatch(/Evento cancelado em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    expect(html).not.toContain('<form');
  });
});
