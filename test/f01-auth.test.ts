import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { runSeed } from '../src/seed.js';
import { get, login, makeApp, postForm, resetDb, SEED, SEED_PASSWORD, sessionCookie, type TestApp } from './helpers.js';

let t: TestApp;

beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetDb(t.db);
});

describe('plataforma', () => {
  it('GET /healthz → {ok:true}', async () => {
    const res = await get(t.app, '/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('migrate é idempotente (nada novo para aplicar)', async () => {
    expect(await migrate(t.db)).toEqual([]);
    const { rows } = await t.db.query('SELECT name FROM schema_migrations ORDER BY name');
    expect(rows.map((r) => r.name)).toContain('001_auth.sql');
  });

  it('rota inexistente → 404 HTML com layout', async () => {
    const res = await get(t.app, '/nao-existe');
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Entrar');
  });
});

describe('seed (F01-AC5)', () => {
  it('as três contas da seed entram e são redirecionadas conforme o papel', async () => {
    for (const [acc, target] of [
      [SEED.organizerA, '/org/events'],
      [SEED.organizerB, '/org/events'],
      [SEED.participant, '/'],
    ] as const) {
      const res = await postForm(t.app, '/login', { email: acc.email, password: SEED_PASSWORD });
      expect(res.statusCode, acc.email).toBe(303);
      expect(res.headers.location).toBe(target);
      expect(sessionCookie(res)).toMatch(/^sid=[0-9a-f]{64}$/);
    }
  });

  it('roda de novo sem erro, sem duplicar e restaurando credenciais', async () => {
    await t.db.query(`UPDATE users SET password_hash = 'x', name = 'Mudado' WHERE email = $1`, [SEED.organizerA.email]);
    await runSeed(t.db);
    await runSeed(t.db);
    const { rows } = await t.db.query('SELECT email, name, role FROM users ORDER BY email');
    expect(rows).toEqual([
      { email: SEED.organizerA.email, name: 'Organizador A', role: 'organizer' },
      { email: SEED.organizerB.email, name: 'Organizador B', role: 'organizer' },
      { email: SEED.participant.email, name: 'Participante Seed', role: 'participant' },
    ]);
    await login(t.app, SEED.organizerA.email, SEED_PASSWORD);
  });

  it('o cookie de sessão é httpOnly, SameSite=Lax e path=/', async () => {
    const res = await postForm(t.app, '/login', { email: SEED.participant.email, password: SEED_PASSWORD });
    const sid = res.cookies.find((c) => c.name === 'sid')!;
    expect(sid.httpOnly).toBe(true);
    expect(sid.sameSite).toBe('Lax');
    expect(sid.path).toBe('/');
  });
});

describe('login', () => {
  it('senha errada → 401 "E-mail ou senha inválidos" sem cookie', async () => {
    const res = await postForm(t.app, '/login', { email: SEED.participant.email, password: 'errada' });
    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('E-mail ou senha inválidos');
    expect(sessionCookie(res)).toBeNull();
  });

  it('e-mail desconhecido ou campos vazios → 401', async () => {
    expect((await postForm(t.app, '/login', { email: 'ninguem@x.test', password: 'catraca123' })).statusCode).toBe(401);
    expect((await postForm(t.app, '/login', {})).statusCode).toBe(401);
  });

  it('e-mail é aceito com maiúsculas e espaços', async () => {
    const res = await postForm(t.app, '/login', { email: '  Participante@Catraca.TEST ', password: SEED_PASSWORD });
    expect(res.statusCode).toBe(303);
  });

  it('participante volta para next relativo; next externo é ignorado', async () => {
    const ok = await postForm(t.app, '/login', { email: SEED.participant.email, password: SEED_PASSWORD, next: '/events/evt_x' });
    expect(ok.headers.location).toBe('/events/evt_x');
    const evil = await postForm(t.app, '/login', { email: SEED.participant.email, password: SEED_PASSWORD, next: '//evil.test' });
    expect(evil.headers.location).toBe('/');
  });

  it('organizador vai para /org/events (ou next dentro de /org/)', async () => {
    const a = await postForm(t.app, '/login', { email: SEED.organizerA.email, password: SEED_PASSWORD, next: '/' });
    expect(a.headers.location).toBe('/org/events');
    const b = await postForm(t.app, '/login', { email: SEED.organizerA.email, password: SEED_PASSWORD, next: '/org/events/evt_1' });
    expect(b.headers.location).toBe('/org/events/evt_1');
  });

  it('GET /login preserva next no formulário (escapado)', async () => {
    const res = await get(t.app, '/login?next=%2Forg%2Fevents');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('name="next" value="/org/events"');
  });
});

describe('cadastro e sessão (F01-AC4)', () => {
  it('cria conta, vê nome e Sair, sai e entra de novo', async () => {
    const signup = await postForm(t.app, '/signup', { name: 'Maria Teste', email: 'Maria@Exemplo.test', password: 'abc123' });
    expect(signup.statusCode).toBe(303);
    expect(signup.headers.location).toBe('/');
    const cookie = sessionCookie(signup)!;
    expect(cookie).toBeTruthy();

    const home = await get(t.app, '/', cookie);
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain('Maria Teste');
    expect(home.body).toContain('Sair');
    expect(home.body).toContain('Meus ingressos');

    const { rows } = await t.db.query('SELECT email, role FROM users WHERE name = $1', ['Maria Teste']);
    expect(rows).toEqual([{ email: 'maria@exemplo.test', role: 'participant' }]);

    const logout = await postForm(t.app, '/logout', {}, cookie);
    expect(logout.statusCode).toBe(303);
    expect(logout.headers.location).toBe('/');
    expect(logout.cookies.find((c) => c.name === 'sid')?.value).toBe('');

    // O cookie antigo não vale mais: sessão apagada no banco.
    const after = await get(t.app, '/', cookie);
    expect(after.body).toContain('Entrar');
    expect(after.body).not.toContain('Maria Teste');
    const org = await get(t.app, '/org/events', cookie);
    expect(org.statusCode).toBe(302);

    const again = await login(t.app, 'maria@exemplo.test', 'abc123');
    expect((await get(t.app, '/', again)).body).toContain('Maria Teste');
  });

  it('e-mail duplicado (inclusive com outra caixa) → 409 "E-mail já cadastrado"', async () => {
    const res = await postForm(t.app, '/signup', { name: 'Outro', email: SEED.participant.email, password: 'abc123' });
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('E-mail já cadastrado');
    const res2 = await postForm(t.app, '/signup', { name: 'Outro', email: 'PARTICIPANTE@catraca.test', password: 'abc123' });
    expect(res2.statusCode).toBe(409);
    const { rows } = await t.db.query('SELECT count(*)::int AS n FROM users');
    expect(rows[0].n).toBe(3);
  });

  it('validação: nome, e-mail e senha ≥ 6 → 422 com mensagens', async () => {
    const res = await postForm(t.app, '/signup', { name: ' ', email: 'invalido', password: '123' });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('Informe seu nome');
    expect(res.body).toContain('Informe um e-mail válido');
    expect(res.body).toContain('A senha deve ter pelo menos 6 caracteres');
    expect(sessionCookie(res)).toBeNull();
  });

  it('nome com HTML é escapado na página', async () => {
    const signup = await postForm(t.app, '/signup', { name: '<b>X</b>', email: 'x@x.test', password: 'abc123' });
    const home = await get(t.app, '/', sessionCookie(signup)!);
    expect(home.body).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(home.body).not.toContain('<b>X</b>');
  });

  it('cookie inválido ou sessão expirada → visitante', async () => {
    expect((await get(t.app, '/', 'sid=naoexiste')).body).toContain('Entrar');
    const cookie = await login(t.app, SEED.participant.email, SEED_PASSWORD);
    await t.db.query(`UPDATE sessions SET expires_at = now() - interval '1 second'`);
    const res = await get(t.app, '/', cookie);
    expect(res.body).toContain('Entrar');
    expect(res.body).not.toContain('Participante Seed');
  });
});

describe('área de organizador (F01-AC6, R13)', () => {
  it('visitante em /org/events → 302 para /login?next=…', async () => {
    const res = await get(t.app, '/org/events');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/login?next=%2Forg%2Fevents');
    expect(res.body).not.toContain('Meus eventos');
  });

  it('visitante em sub-rota /org/... desconhecida não vê área de organizador', async () => {
    const res = await get(t.app, '/org/events/evt_qualquer');
    expect([302, 404]).toContain(res.statusCode);
    expect(res.body).not.toContain('Meus eventos');
  });

  it('participante → 403 "Acesso restrito a organizadores"', async () => {
    const cookie = await login(t.app, SEED.participant.email, SEED_PASSWORD);
    const res = await get(t.app, '/org/events', cookie);
    expect(res.statusCode).toBe(403);
    expect(res.body).toContain('Acesso restrito a organizadores');
    expect(res.body).not.toContain('<h1>Meus eventos</h1>');
  });

  it('organizador A → 200 "Meus eventos"', async () => {
    const cookie = await login(t.app, SEED.organizerA.email, SEED_PASSWORD);
    const res = await get(t.app, '/org/events', cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<h1>Meus eventos</h1>');
    expect(res.body).toContain('Organizador A');
  });
});

describe('requireParticipant', () => {
  it('visitante → 302 login; organizador → 403; participante passa', async () => {
    const { buildApp } = await import('../src/app.js');
    const { requireParticipant } = await import('../src/auth/guards.js');
    const app = buildApp({ db: t.db, config: t.config });
    app.get('/teste-participante', { preHandler: requireParticipant }, async () => 'ok');
    await app.ready();
    try {
      const anon = await get(app, '/teste-participante');
      expect(anon.statusCode).toBe(302);
      expect(anon.headers.location).toBe('/login?next=%2Fteste-participante');

      const org = await get(app, '/teste-participante', await login(app, SEED.organizerB.email, SEED_PASSWORD));
      expect(org.statusCode).toBe(403);
      expect(org.body).toContain('Apenas participantes podem comprar');

      const part = await get(app, '/teste-participante', await login(app, SEED.participant.email, SEED_PASSWORD));
      expect(part.statusCode).toBe(200);
      expect(part.body).toBe('ok');
    } finally {
      await app.close();
    }
  });
});
