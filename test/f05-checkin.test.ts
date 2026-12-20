/**
 * F05 — check-in na página de gestão.
 * Critérios: F05-AC1..AC6 (ordem de R10), XF-09 (acesso), XF-10 (só códigos do próprio evento),
 * XF-11 (ingressos de F03, vitrine e parceiro). Gates: GATEWAY_DELAY_SCALE=0.01, WORKER_POLL_MS=20.
 * Cancelamento (F06) ainda não existe nesta branch: o evento é cancelado por SQL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CHECKIN_MSG, checkIn } from '../src/checkin/service.js';
import { toInputValue } from '../src/lib/dates.js';
import { getTicketById, purchaseTicket, type TicketChannel, type TicketRow } from '../src/purchases/service.js';
import { processDueAttempts } from '../src/purchases/worker.js';
import { get, login, makeApp, postForm, resetDb, SEED, SEED_PASSWORD, startTestWorker, waitFor, type TestApp } from './helpers.js';

let t: TestApp;
let A: string;
let B: string;
let P: string;

const DAY = 24 * 60 * 60 * 1000;
const CARD = { approveFast: '4000000000000001', declineFast: '4000000000000002', approveSlow: '4000000000000003' };

async function createEvent(cookie: string, capacity = '10'): Promise<string> {
  const res = await postForm(
    t.app,
    '/org/events',
    { name: 'Show F05', venue: 'Teatro', startsAt: toInputValue(new Date(Date.now() + 30 * DAY)), capacity, price: '50,00' },
    cookie,
  );
  expect(res.statusCode).toBe(303);
  const id = /\/org\/events\/(evt_[a-z0-9]+)$/.exec(res.headers.location as string)![1]!;
  expect((await postForm(t.app, `/org/events/${id}/publish`, {}, cookie)).statusCode).toBe(303);
  return id;
}

/** Compra pelo serviço de F03; o gateway responde na hora (delayScale 0) e é processado aqui. */
async function buy(eventId: string, card: string, channel: TicketChannel = 'web'): Promise<TicketRow> {
  const r = await purchaseTicket(t.db, { eventId, cardNumber: card, buyerEmail: 'comprador@catraca.test', channel }, { delayScale: 0 });
  if (!r.ok) throw new Error(`compra falhou: ${r.error}`);
  await processDueAttempts(t.db);
  return (await getTicketById(t.db, r.ticket.id))!;
}

/** Compra que fica pendente (gateway lento sem escala, ~30 s). */
async function buyPending(eventId: string): Promise<TicketRow> {
  const r = await purchaseTicket(t.db, { eventId, cardNumber: CARD.approveSlow, buyerEmail: 'p@catraca.test', channel: 'web' }, { delayScale: 1 });
  if (!r.ok) throw new Error(`compra falhou: ${r.error}`);
  return r.ticket;
}

function checkinHttp(eventId: string, code: string, cookie: string | null = A) {
  return postForm(t.app, `/org/events/${eventId}/checkin`, { code }, cookie ?? undefined);
}

function resultText(body: string): string | null {
  const m = /<p id="checkin-result"[^>]*>([^<]*)<\/p>/.exec(body);
  return m ? m[1]! : null;
}

async function checkedInAt(ticketId: string): Promise<Date | null> {
  return (await getTicketById(t.db, ticketId))!.checkedInAt;
}

async function cancelEventSql(eventId: string) {
  await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [eventId]);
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
});

describe('F05 — página de gestão (XF-10)', () => {
  it('mostra a seção "Check-in" com campo de código e sem resultado antes do envio', async () => {
    const e1 = await createEvent(A);
    const res = await get(t.app, `/org/events/${e1}`, A);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<section id="checkin">');
    expect(res.body).toContain('<h2>Check-in</h2>');
    expect(res.body).toContain(`action="/org/events/${e1}/checkin"`);
    expect(res.body).toMatch(/<input[^>]*name="code"/);
    expect(resultText(res.body)).toBeNull();
  });

  it('em evento cancelado o campo continua disponível', async () => {
    const e1 = await createEvent(A);
    await cancelEventSql(e1);
    const res = await get(t.app, `/org/events/${e1}`, A);
    expect(res.body).toMatch(/<input[^>]*name="code"/);
  });
});

describe('F05 — mensagens de R10 pela rota', () => {
  it('F05-AC5 / F05-AC4: confirmado → "Entrada liberada" e grava checked_in_at; de novo → "Ingresso já utilizado"', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    expect(c1.status).toBe('confirmed');

    const first = await checkinHttp(e1, c1.code);
    expect(first.statusCode).toBe(200);
    expect(resultText(first.body)).toBe(CHECKIN_MSG.ok);
    expect(CHECKIN_MSG.ok).toBe('Entrada liberada');
    const at = await checkedInAt(c1.id);
    expect(at).toBeInstanceOf(Date);

    const second = await checkinHttp(e1, c1.code);
    expect(second.statusCode).toBe(200);
    expect(resultText(second.body)).toBe('Ingresso já utilizado');
    expect((await checkedInAt(c1.id))!.getTime()).toBe(at!.getTime());
  });

  it('F05-AC5: código em minúsculas e com espaços é aceito', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    const res = await checkinHttp(e1, `  ${c1.code.toLowerCase()}  `);
    expect(resultText(res.body)).toBe('Entrada liberada');
    expect(await checkedInAt(c1.id)).not.toBeNull();
  });

  it('F05-AC3 / XF-11: recusado e pendente → "Ingresso não confirmado", sem check-in', async () => {
    const e1 = await createEvent(A);
    const c2 = await buy(e1, CARD.declineFast);
    expect(c2.status).toBe('declined');
    const cp = await buyPending(e1);
    expect(cp.status).toBe('pending');

    for (const tk of [c2, cp]) {
      const res = await checkinHttp(e1, tk.code);
      expect(res.statusCode).toBe(200);
      expect(resultText(res.body)).toBe('Ingresso não confirmado');
      expect(await checkedInAt(tk.id)).toBeNull();
    }
  });

  it('F05-AC1: código inexistente ou vazio → "Ingresso inválido para este evento"', async () => {
    const e1 = await createEvent(A);
    for (const code of ['ZZZZZZZZ', 'zzzzzzzz', '', '<script>']) {
      const res = await checkinHttp(e1, code);
      expect(res.statusCode).toBe(200);
      expect(resultText(res.body)).toBe('Ingresso inválido para este evento');
    }
  });

  it('F05-AC1 / XF-10: código de evento de outro organizador → inválido e o ingresso segue sem check-in', async () => {
    const e1 = await createEvent(A);
    const e2 = await createEvent(B);
    const c3 = await buy(e2, CARD.approveFast);
    expect(c3.status).toBe('confirmed');

    const res = await checkinHttp(e1, c3.code);
    expect(resultText(res.body)).toBe('Ingresso inválido para este evento');
    expect(await checkedInAt(c3.id)).toBeNull();
  });

  it('F05-AC1: código de outro evento do mesmo organizador → inválido', async () => {
    const e1 = await createEvent(A);
    const other = await createEvent(A);
    const tk = await buy(other, CARD.approveFast);
    const res = await checkinHttp(e1, tk.code);
    expect(resultText(res.body)).toBe('Ingresso inválido para este evento');
    expect(await checkedInAt(tk.id)).toBeNull();
  });

  it('F05-AC2: evento cancelado (ingresso estornado) → "Evento cancelado"', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    await cancelEventSql(e1);
    await t.db.query(`UPDATE tickets SET status = 'refunded' WHERE id = $1`, [c1.id]);

    const res = await checkinHttp(e1, c1.code);
    expect(res.statusCode).toBe(200);
    expect(resultText(res.body)).toBe('Evento cancelado');
    expect(await checkedInAt(c1.id)).toBeNull();
  });

  it('XF-11: ingresso de parceiro (channel=partner) confirmado → "Entrada liberada"', async () => {
    const e1 = await createEvent(A);
    const tk = await buy(e1, CARD.approveFast, 'partner');
    expect(tk.channel).toBe('partner');
    expect(tk.status).toBe('confirmed');
    const res = await checkinHttp(e1, tk.code);
    expect(resultText(res.body)).toBe('Entrada liberada');
    expect(await checkedInAt(tk.id)).not.toBeNull();
  });

  it('XF-11: com o worker do gateway no ar (escala dos gates), vitrine confirmada → liberada; recusada → não confirmado', async () => {
    const e1 = await createEvent(A);
    const worker = startTestWorker(t.db);
    try {
      const ok = await postForm(t.app, `/events/${e1}/purchase`, { cardNumber: CARD.approveFast }, P);
      const no = await postForm(t.app, `/events/${e1}/purchase`, { cardNumber: CARD.declineFast }, P);
      expect(ok.statusCode).toBe(303);
      expect(no.statusCode).toBe(303);
      const { rows } = await t.db.query<{ id: string; code: string }>(
        `SELECT id, code FROM tickets WHERE event_id = $1 ORDER BY created_at`,
        [e1],
      );
      expect(rows).toHaveLength(2);
      await waitFor(async () => {
        const r = await t.db.query(`SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status <> 'pending'`, [e1]);
        return r.rows[0].n === 2;
      });
      const [okTk, noTk] = await Promise.all(rows.map((r) => getTicketById(t.db, r.id)));
      expect(okTk!.status).toBe('confirmed');
      expect(noTk!.status).toBe('declined');
      expect(resultText((await checkinHttp(e1, okTk!.code)).body)).toBe('Entrada liberada');
      expect(resultText((await checkinHttp(e1, noTk!.code)).body)).toBe('Ingresso não confirmado');
    } finally {
      await worker.stop();
    }
  });
});

describe('F05-AC6 — precedência da ordem de R10', () => {
  it('código de outro evento num evento cancelado → inválido (não "Evento cancelado")', async () => {
    const e1 = await createEvent(A);
    const other = await createEvent(A);
    const tk = await buy(other, CARD.approveFast);
    await cancelEventSql(e1);
    expect(resultText((await checkinHttp(e1, tk.code)).body)).toBe('Ingresso inválido para este evento');
    expect(resultText((await checkinHttp(e1, 'ZZZZZZZZ')).body)).toBe('Ingresso inválido para este evento');
  });

  it('evento cancelado + ingresso pendente → "Evento cancelado"', async () => {
    const e1 = await createEvent(A);
    const cp = await buyPending(e1);
    await cancelEventSql(e1);
    expect(resultText((await checkinHttp(e1, cp.code)).body)).toBe('Evento cancelado');
  });

  it('evento cancelado + ingresso já utilizado → "Evento cancelado"', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    expect(resultText((await checkinHttp(e1, c1.code)).body)).toBe('Entrada liberada');
    await cancelEventSql(e1);
    expect(resultText((await checkinHttp(e1, c1.code)).body)).toBe('Evento cancelado');
  });

  it('evento cancelado + ingresso confirmado sem check-in → "Evento cancelado" e nada é gravado', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    await cancelEventSql(e1);
    expect(resultText((await checkinHttp(e1, c1.code)).body)).toBe('Evento cancelado');
    expect(await checkedInAt(c1.id)).toBeNull();
  });

  it('ingresso estornado/recusado já com check-in, evento publicado → "Ingresso não confirmado" antes de "já utilizado"', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    const c2 = await buy(e1, CARD.declineFast);
    await t.db.query(`UPDATE tickets SET status = 'refunded', checked_in_at = now() WHERE id = $1`, [c1.id]);
    await t.db.query(`UPDATE tickets SET checked_in_at = now() WHERE id = $1`, [c2.id]);
    expect(resultText((await checkinHttp(e1, c1.code)).body)).toBe('Ingresso não confirmado');
    expect(resultText((await checkinHttp(e1, c2.code)).body)).toBe('Ingresso não confirmado');
  });

  it('serviço devolve o tipo do resultado junto da mensagem', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    expect(await checkIn(t.db, e1, 'ZZZZZZZZ')).toEqual({ result: 'invalid', message: 'Ingresso inválido para este evento' });
    expect(await checkIn(t.db, e1, c1.code)).toEqual({ result: 'ok', message: 'Entrada liberada' });
    expect(await checkIn(t.db, e1, c1.code)).toEqual({ result: 'used', message: 'Ingresso já utilizado' });
    await cancelEventSql(e1);
    expect(await checkIn(t.db, e1, c1.code)).toEqual({ result: 'cancelled', message: 'Evento cancelado' });
  });
});

describe('F05 — concorrência', () => {
  it('10 check-ins simultâneos do mesmo código: exatamente um "Entrada liberada"', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);
    const results = await Promise.all(Array.from({ length: 10 }, () => checkIn(t.db, e1, c1.code)));
    expect(results.filter((r) => r.result === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r.result === 'used')).toHaveLength(9);
  });
});

describe('XF-09 — acesso (R13)', () => {
  it('participante → 403; organizador B → 404 "Evento não encontrado"; deslogado → 302 login; nada é gravado', async () => {
    const e1 = await createEvent(A);
    const c1 = await buy(e1, CARD.approveFast);

    const asP = await checkinHttp(e1, c1.code, P);
    expect(asP.statusCode).toBe(403);
    expect(resultText(asP.body)).toBeNull();

    const asB = await checkinHttp(e1, c1.code, B);
    expect(asB.statusCode).toBe(404);
    expect(asB.body).toContain('Evento não encontrado');
    expect(asB.body).not.toContain('Show F05');
    expect(resultText(asB.body)).toBeNull();

    const anon = await checkinHttp(e1, c1.code, null);
    expect(anon.statusCode).toBe(302);
    expect(anon.headers.location).toMatch(/^\/login/);

    expect(await checkedInAt(c1.id)).toBeNull();
  });

  it('evento inexistente → 404', async () => {
    const res = await checkinHttp('evt_inexistente', 'ZZZZZZZZ');
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Evento não encontrado');
  });
});
