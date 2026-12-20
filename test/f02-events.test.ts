import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { renderCancelSection } from '../src/cancellation/section.js';
import { renderCheckinSection } from '../src/checkin/section.js';
import { renderDashboardSection } from '../src/dashboard/section.js';
import { toInputValue } from '../src/lib/dates.js';
import { newId, newTicketCode } from '../src/lib/ids.js';
import { availableSeats, occupiedSeats } from '../src/events/seats.js';
import {
  getOwnedEvent,
  getPublicEvent,
  listPublicEvents,
  MSG,
  updateEvent,
  validateEventInput,
  type EventRow,
} from '../src/events/service.js';
import { renderManagePage } from '../src/events/views.js';
import { get, login, makeApp, postForm, resetDb, SEED, SEED_PASSWORD, type TestApp } from './helpers.js';

let t: TestApp;
let A: string;
let B: string;
let P: string;

const DAY = 24 * 60 * 60 * 1000;
/** datetime-local (UTC−03:00) relativo a agora. */
const inDays = (days: number) => toInputValue(new Date(Date.now() + days * DAY));

function eventForm(over: Record<string, string> = {}) {
  return { name: 'Show da Catraca', venue: 'Teatro Central', startsAt: inDays(30), capacity: '2', price: '100,00', ...over };
}

async function userId(email: string): Promise<string> {
  const { rows } = await t.db.query('SELECT id FROM users WHERE email = $1', [email]);
  return rows[0].id;
}

/** Cria evento como A via HTTP e devolve o id. */
async function createAs(cookie: string, over: Record<string, string> = {}): Promise<string> {
  const res = await postForm(t.app, '/org/events', eventForm(over), cookie);
  expect(res.statusCode).toBe(303);
  const m = /^\/org\/events\/(evt_[a-z0-9]{10})$/.exec(res.headers.location as string);
  expect(m).not.toBeNull();
  return m![1]!;
}

async function publish(cookie: string, id: string) {
  const res = await postForm(t.app, `/org/events/${id}/publish`, {}, cookie);
  expect(res.statusCode).toBe(303);
}

/** Insere ingresso direto no banco (F03 ainda não existe). */
async function insertTicket(eventId: string, status: string, priceCents = 10000) {
  await t.db.query(
    `INSERT INTO tickets (id, event_id, code, user_id, buyer_email, channel, status, price_cents)
     VALUES ($1, $2, $3, NULL, 'comprador@catraca.test', 'web', $4, $5)`,
    [newId('tkt'), eventId, newTicketCode(), status, priceCents],
  );
}

async function eventRow(id: string) {
  const { rows } = await t.db.query('SELECT * FROM events WHERE id = $1', [id]);
  return rows[0];
}

async function countEvents(): Promise<number> {
  const { rows } = await t.db.query('SELECT count(*)::int AS n FROM events');
  return rows[0].n;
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

describe('validateEventInput', () => {
  const now = new Date();
  it('aceita preço "100", "100,00", "100.00" e "1.234,50"', () => {
    for (const [price, cents] of [
      ['100', 10000],
      ['100,00', 10000],
      ['100.00', 10000],
      ['1.234,50', 123450],
    ] as const) {
      const r = validateEventInput(eventForm({ price }), now);
      expect(r.ok && r.value.priceCents, price).toBe(cents);
    }
  });

  it('lista todas as mensagens de erro', () => {
    const r = validateEventInput({ name: ' ', venue: '', startsAt: 'amanhã', capacity: '1.5', price: '0' }, now);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toEqual([
      MSG.nameRequired,
      MSG.venueRequired,
      MSG.invalidDate,
      MSG.invalidCapacity,
      MSG.invalidPrice,
    ]);
    expect(MSG.invalidCapacity).toBe('Lotação deve ser um número inteiro maior ou igual a 1');
  });

  it('data no passado → "A data de início precisa estar no futuro"', () => {
    const r = validateEventInput(eventForm({ startsAt: inDays(-1) }), now);
    expect(!r.ok && r.errors).toEqual(['A data de início precisa estar no futuro']);
  });

  it('lotação: 0, -1, 1.5, abc rejeitadas; 1 aceita', () => {
    for (const capacity of ['0', '-1', '1.5', 'abc', '']) {
      const r = validateEventInput(eventForm({ capacity }), now);
      expect(!r.ok && r.errors, capacity).toEqual([MSG.invalidCapacity]);
    }
    expect(validateEventInput(eventForm({ capacity: '1' }), now).ok).toBe(true);
  });
});

describe('seats (R05)', () => {
  it('occupiedSeats conta só pending + confirmed; availableSeats zera cancelado', async () => {
    const id = await createAs(A);
    for (const s of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) await insertTicket(id, s);
    expect(await occupiedSeats(t.db, id)).toBe(2);
    expect(availableSeats({ status: 'published', capacity: 5 }, 2)).toBe(3);
    expect(availableSeats({ status: 'published', capacity: 1 }, 2)).toBe(0);
    expect(availableSeats({ status: 'cancelled', capacity: 5 }, 0)).toBe(0);
  });
});

describe('criação (F02-AC1, F02-AC5)', () => {
  it('cria rascunho e redireciona para a gestão (C02.1, C02.9)', async () => {
    const id = await createAs(A);
    const row = await eventRow(id);
    expect(row).toMatchObject({ name: 'Show da Catraca', venue: 'Teatro Central', capacity: 2, price_cents: 10000, status: 'draft' });
    expect(row.organizer_id).toBe(await userId(SEED.organizerA.email));

    const page = await get(t.app, `/org/events/${id}`, A);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Show da Catraca');
    expect(page.body).toContain('data-field="status">rascunho');
    expect(page.body).toContain(`action="/org/events/${id}/edit"`);
    expect(page.body).toContain(`action="/org/events/${id}/publish"`);
    expect(page.body).toContain('Publicar');
    expect(page.body).toContain('value="100,00"');
  });

  it('GET /org/events/new mostra o formulário; lista tem link "Novo evento"', async () => {
    const form = await get(t.app, '/org/events/new', A);
    expect(form.statusCode).toBe(200);
    expect(form.body).toContain('action="/org/events"');
    for (const f of ['name', 'venue', 'startsAt', 'capacity', 'price']) expect(form.body).toContain(`name="${f}"`);
    const list = await get(t.app, '/org/events', A);
    expect(list.body).toContain('href="/org/events/new"');
    expect(list.body).toContain('Novo evento');
  });

  it('data no passado → 422, nada criado (C02.2)', async () => {
    const res = await postForm(t.app, '/org/events', eventForm({ startsAt: inDays(-1) }), A);
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('A data de início precisa estar no futuro');
    expect(res.body).toContain('value="Show da Catraca"'); // valores preservados
    expect(await countEvents()).toBe(0);
  });

  it.each([
    [{ capacity: '0' }, 'Lotação deve ser um número inteiro maior ou igual a 1'],
    [{ capacity: '1.5' }, 'Lotação deve ser um número inteiro maior ou igual a 1'],
    [{ price: '0' }, 'Preço deve ser maior que zero'],
    [{ price: '0,00' }, 'Preço deve ser maior que zero'],
    [{ name: '' }, 'Nome é obrigatório'],
    [{ venue: '  ' }, 'Local é obrigatório'],
    [{ startsAt: '' }, 'Data de início inválida'],
  ])('%o → 422 "%s" (C02.3)', async (over, message) => {
    const res = await postForm(t.app, '/org/events', eventForm(over), A);
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain(message);
    expect(await countEvents()).toBe(0);
  });

  it('nome com HTML é escapado', async () => {
    const id = await createAs(A, { name: '<script>x</script>' });
    const page = await get(t.app, `/org/events/${id}`, A);
    expect(page.body).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(page.body).not.toContain('<script>x</script>');
  });
});

describe('publicação e vitrine (F02-AC2)', () => {
  it('rascunho fora da vitrine; publicado aparece com preço e vagas (C02.4, C02.5)', async () => {
    const id = await createAs(A);
    const before = await get(t.app, '/');
    expect(before.statusCode).toBe(200);
    expect(before.body).not.toContain('Show da Catraca');

    await publish(A, id);
    expect((await eventRow(id)).status).toBe('published');
    expect((await eventRow(id)).published_at).not.toBeNull();

    const after = await get(t.app, '/');
    expect(after.body).toContain('Show da Catraca');
    expect(after.body).toContain('R$ 100,00');
    expect(after.body).toContain('Teatro Central');
    expect(after.body).toContain('data-field="availableSeats">2<');
    expect(after.body).toContain(`href="/events/${id}"`);

    const page = await get(t.app, `/org/events/${id}`, A);
    expect(page.body).toContain('data-field="status">publicado');
    expect(page.body).not.toContain(`action="/org/events/${id}/publish"`);
  });

  it('publicar de novo é no-op (303, continua publicado)', async () => {
    const id = await createAs(A);
    await publish(A, id);
    const first = (await eventRow(id)).published_at;
    await publish(A, id);
    const row = await eventRow(id);
    expect(row.status).toBe('published');
    expect(row.published_at).toEqual(first);
  });

  it('vagas descontam pending+confirmed; sem vagas mostra "Ingressos esgotados"; ordem por data', async () => {
    const late = await createAs(A, { name: 'Evento Tarde', startsAt: inDays(60) });
    const soon = await createAs(A, { name: 'Evento Cedo', startsAt: inDays(10), capacity: '3' });
    await publish(A, late);
    await publish(A, soon);
    await insertTicket(late, 'pending');
    await insertTicket(late, 'confirmed');
    await insertTicket(soon, 'declined');
    await insertTicket(soon, 'pending');

    const list = await listPublicEvents(t.db);
    expect(list.map((e) => [e.name, e.availableSeats])).toEqual([
      ['Evento Cedo', 2],
      ['Evento Tarde', 0],
    ]);
    expect((await getPublicEvent(t.db, late))?.availableSeats).toBe(0);

    const home = await get(t.app, '/');
    expect(home.body.indexOf('Evento Cedo')).toBeLessThan(home.body.indexOf('Evento Tarde'));
    expect(home.body).toContain('Ingressos esgotados');
    expect(home.body).toContain('data-field="availableSeats">2<');
  });

  it('getPublicEvent: rascunho e inexistente → null', async () => {
    const id = await createAs(A);
    expect(await getPublicEvent(t.db, id)).toBeNull();
    expect(await getPublicEvent(t.db, 'evt_naoexiste')).toBeNull();
  });
});

describe('edição (F02-AC1, F02-AC3, F02-AC4)', () => {
  it('data no passado ao editar → 422 (C02.6)', async () => {
    const id = await createAs(A);
    await publish(A, id);
    const res = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ startsAt: inDays(-1) }), A);
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('A data de início precisa estar no futuro');
    expect((await eventRow(id)).starts_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('lotação abaixo das ocupadas → 422 com N; lotação mantida (C02.7)', async () => {
    const id = await createAs(A);
    await publish(A, id);
    await insertTicket(id, 'pending');
    await insertTicket(id, 'confirmed');
    await insertTicket(id, 'declined');
    const res = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ capacity: '1' }), A);
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');
    expect((await eventRow(id)).capacity).toBe(2);

    // igual às ocupadas é aceito
    const eq = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ capacity: '2' }), A);
    expect(eq.statusCode).toBe(303);
  });

  it('aumentar lotação e mudar preço: novo preço vigente, ingressos intactos (C02.8)', async () => {
    const id = await createAs(A);
    await publish(A, id);
    await insertTicket(id, 'pending', 10000);
    await insertTicket(id, 'confirmed', 10000);
    const res = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ capacity: '3', price: '150,00' }), A);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/org/events/${id}`);

    expect(await eventRow(id)).toMatchObject({ capacity: 3, price_cents: 15000 });
    const { rows } = await t.db.query('SELECT price_cents FROM tickets WHERE event_id = $1', [id]);
    expect(rows.map((r) => r.price_cents)).toEqual([10000, 10000]);

    const page = await get(t.app, `/org/events/${id}`, A);
    expect(page.body).toContain('data-field="capacity">3<');
    expect(page.body).toContain('R$ 150,00');
    const home = await get(t.app, '/');
    expect(home.body).toContain('R$ 150,00');
    expect(home.body).toContain('data-field="availableSeats">1<');
  });

  it('edita nome, local e data', async () => {
    const id = await createAs(A);
    const startsAt = inDays(45);
    const res = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ name: 'Novo Nome', venue: 'Novo Local', startsAt }), A);
    expect(res.statusCode).toBe(303);
    const row = await eventRow(id);
    expect(row).toMatchObject({ name: 'Novo Nome', venue: 'Novo Local' });
    expect(toInputValue(row.starts_at)).toBe(startsAt);
  });

  it('validação inválida na edição → 422 com valores digitados', async () => {
    const id = await createAs(A);
    const res = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ name: 'Rascunho X', price: '0' }), A);
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('Preço deve ser maior que zero');
    expect(res.body).toContain('value="Rascunho X"');
    expect((await eventRow(id)).price_cents).toBe(10000);
  });

  it('updateEvent trava a linha do evento (FOR UPDATE) antes de contar vagas', async () => {
    const id = await createAs(A);
    const organizerId = await userId(SEED.organizerA.email);
    const client = await t.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [id]);
      // edição concorrente fica esperando a trava
      const pending = updateEvent(t.db, organizerId, id, eventForm({ capacity: '1' }));
      await new Promise((r) => setTimeout(r, 150));
      await client.query(
        `INSERT INTO tickets (id, event_id, code, buyer_email, channel, status, price_cents)
         VALUES ($1, $2, $3, 'x@catraca.test', 'web', 'pending', 10000), ($4, $2, $5, 'y@catraca.test', 'web', 'confirmed', 10000)`,
        [newId('tkt'), id, newTicketCode(), newId('tkt'), newTicketCode()],
      );
      await client.query('COMMIT');
      const result = await pending;
      expect(result.ok).toBe(false);
      expect(!result.ok && result.errors).toEqual(['A lotação não pode ser menor que as vagas ocupadas (2)']);
    } finally {
      client.release();
    }
    expect((await eventRow(id)).capacity).toBe(2);
  });
});

describe('isolamento entre organizadores (F02-AC6, XF-01)', () => {
  it('B não vê eventos de A na lista (C02.10)', async () => {
    await createAs(A, { name: 'Evento Secreto de A' });
    const own = await get(t.app, '/org/events', A);
    expect(own.body).toContain('Evento Secreto de A');
    const res = await get(t.app, '/org/events', B);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('Evento Secreto de A');
    expect(res.body).toContain('Você ainda não criou eventos');
  });

  it('B em gestão/edição/publicação de A → 404 sem dados, evento intacto (C02.11)', async () => {
    const id = await createAs(A, { name: 'Evento Secreto de A', venue: 'Local Secreto', capacity: '77', price: '123,45' });
    const before = await eventRow(id);
    const responses = [
      await get(t.app, `/org/events/${id}`, B),
      await postForm(t.app, `/org/events/${id}/edit`, eventForm({ name: 'Hack', capacity: '9' }), B),
      await postForm(t.app, `/org/events/${id}/publish`, {}, B),
    ];
    for (const res of responses) {
      expect(res.statusCode).toBe(404);
      expect(res.body).toContain('Evento não encontrado');
      for (const leak of ['Evento Secreto de A', 'Local Secreto', '77', '123,45', id]) expect(res.body).not.toContain(leak);
    }
    expect(await eventRow(id)).toEqual(before);
    expect(await getOwnedEvent(t.db, await userId(SEED.organizerB.email), id)).toBeNull();
  });

  it('evento inexistente → 404 "Evento não encontrado"', async () => {
    const res = await get(t.app, '/org/events/evt_naoexiste', A);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Evento não encontrado');
  });

  it('participante → 403, visitante → 302 login, sem dados (C02.12)', async () => {
    const id = await createAs(A, { name: 'Evento Secreto de A' });
    const routes: Array<[string, string]> = [
      ['GET', '/org/events'],
      ['GET', '/org/events/new'],
      ['GET', `/org/events/${id}`],
      ['POST', '/org/events'],
      ['POST', `/org/events/${id}/edit`],
      ['POST', `/org/events/${id}/publish`],
    ];
    for (const [method, url] of routes) {
      const asP = method === 'GET' ? await get(t.app, url, P) : await postForm(t.app, url, eventForm(), P);
      expect(asP.statusCode, `${method} ${url}`).toBe(403);
      expect(asP.body).not.toContain('Evento Secreto de A');
      const anon = method === 'GET' ? await get(t.app, url) : await postForm(t.app, url, eventForm());
      expect(anon.statusCode, `${method} ${url}`).toBe(302);
      expect(anon.headers.location).toMatch(/^\/login\?next=/);
      expect(anon.body).not.toContain('Evento Secreto de A');
    }
    expect(await countEvents()).toBe(1);
    expect((await eventRow(id)).status).toBe('draft');
  });
});

describe('evento cancelado (F02-AC7, C02.13)', () => {
  it('fora da vitrine, edição e publicação rejeitadas, gestão sem formulário', async () => {
    const id = await createAs(A, { name: 'Evento Cancelável' });
    await publish(A, id);
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);

    expect((await get(t.app, '/')).body).not.toContain('Evento Cancelável');
    expect(await listPublicEvents(t.db)).toEqual([]);
    expect(await getPublicEvent(t.db, id)).toBeNull();

    const edit = await postForm(t.app, `/org/events/${id}/edit`, eventForm({ name: 'Outro', capacity: '5' }), A);
    expect(edit.statusCode).toBe(409);
    expect(edit.body).toContain('Evento cancelado não pode ser editado');

    const pub = await postForm(t.app, `/org/events/${id}/publish`, {}, A);
    expect(pub.statusCode).toBe(409);
    expect(pub.body).toContain('Evento cancelado não pode ser publicado');

    const row = await eventRow(id);
    expect(row).toMatchObject({ name: 'Evento Cancelável', capacity: 2, status: 'cancelled' });

    const page = await get(t.app, `/org/events/${id}`, A);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Evento cancelado');
    expect(page.body).toContain('data-field="status">cancelado');
    expect(page.body).not.toContain(`action="/org/events/${id}/edit"`);
    expect(page.body).not.toContain(`action="/org/events/${id}/publish"`);
  });

  it('rascunho cancelado também não pode ser publicado', async () => {
    const id = await createAs(A);
    await t.db.query(`UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    const pub = await postForm(t.app, `/org/events/${id}/publish`, {}, A);
    expect(pub.statusCode).toBe(409);
    expect((await eventRow(id)).status).toBe('cancelled');
  });
});

describe('pontos de extensão da página de gestão', () => {
  it('seções de extensão renderizam (stubs substituídos por F05/F06/F07; cancelamento vazio em rascunho)', async () => {
    const id = await createAs(A);
    const event = (await getOwnedEvent(t.db, await userId(SEED.organizerA.email), id)) as EventRow;
    const ctx = { db: t.db, event, user: null };
    expect(await renderDashboardSection(ctx)).toContain('<section id="painel">'); // F07 substituiu o stub
    expect(typeof (await renderCheckinSection(ctx))).toBe('string'); // F05 substituiu o stub
    expect(await renderCancelSection(ctx)).toBe('');
  });

  it('renderManagePage aceita status, erros e flash', async () => {
    const id = await createAs(A);
    const event = (await getOwnedEvent(t.db, await userId(SEED.organizerA.email), id)) as EventRow;
    expect(event).toMatchObject({ id, name: 'Show da Catraca', capacity: 2, priceCents: 10000, status: 'draft' });
    expect(event.startsAt).toBeInstanceOf(Date);
    const page = await renderManagePage(
      { db: t.db, event, user: null, flash: { kind: 'checkin', message: 'Entrada liberada', ok: true } },
      { status: 409, errors: ['Mensagem de teste'] },
    );
    expect(page.status).toBe(409);
    expect(page.html).toContain('Mensagem de teste');
    expect(page.html).toContain('Show da Catraca');
    expect((await renderManagePage({ db: t.db, event, user: null })).status).toBe(200);
  });
});
