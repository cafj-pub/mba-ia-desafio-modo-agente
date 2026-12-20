import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteDeps } from '../app.js';
import { html, layout } from '../lib/html.js';
import { hashPassword, verifyPassword } from './password.js';
import { clearSessionCookie, createSession, deleteSession, SESSION_COOKIE, setSessionCookie } from './session.js';
import { createUser, findUserByEmail, normalizeEmail } from './users.js';

export const INVALID_LOGIN_MESSAGE = 'E-mail ou senha inválidos';
export const DUPLICATE_EMAIL_MESSAGE = 'E-mail já cadastrado';
export const MIN_PASSWORD_LENGTH = 6;

type Body = Record<string, string | undefined>;

/** Só aceita caminhos relativos do próprio site ("/..."), nunca "//host" ou "/\host". */
export function safeNext(next: unknown): string | null {
  if (typeof next !== 'string') return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (/[\u0000-\u001f\u007f]/.test(next)) return null;
  return next;
}

function field(body: unknown, name: string): string {
  const v = (body as Body | undefined)?.[name];
  return typeof v === 'string' ? v : '';
}

function sendPage(reply: FastifyReply, request: FastifyRequest, status: number, title: string, body: ReturnType<typeof html>) {
  return reply.code(status).type('text/html; charset=utf-8').send(layout({ title, body, user: request.user }));
}

function loginPage(opts: { email?: string; next?: string | null; error?: string }) {
  return html`<h1>Entrar</h1>
${opts.error ? html`<p class="error" role="alert">${opts.error}</p>` : ''}
<form method="post" action="/login">
  ${opts.next ? html`<input type="hidden" name="next" value="${opts.next}">` : ''}
  <label for="email">E-mail</label>
  <input id="email" name="email" type="email" required value="${opts.email ?? ''}">
  <label for="password">Senha</label>
  <input id="password" name="password" type="password" required>
  <p><button type="submit">Entrar</button></p>
</form>
<p>Não tem conta? <a href="/signup">Criar conta</a></p>`;
}

function signupPage(opts: { name?: string; email?: string; errors?: string[] }) {
  return html`<h1>Criar conta</h1>
${(opts.errors ?? []).map((e) => html`<p class="error" role="alert">${e}</p>`)}
<form method="post" action="/signup">
  <label for="name">Nome</label>
  <input id="name" name="name" required value="${opts.name ?? ''}">
  <label for="email">E-mail</label>
  <input id="email" name="email" type="email" required value="${opts.email ?? ''}">
  <label for="password">Senha (mínimo ${MIN_PASSWORD_LENGTH} caracteres)</label>
  <input id="password" name="password" type="password" required minlength="${MIN_PASSWORD_LENGTH}">
  <p><button type="submit">Criar conta</button></p>
</form>
<p>Já tem conta? <a href="/login">Entrar</a></p>`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const authRoutes: FastifyPluginAsync<RouteDeps> = async (app, { db }) => {
  app.get('/login', async (request, reply) => {
    const next = safeNext((request.query as Body).next);
    return sendPage(reply, request, 200, 'Entrar', loginPage({ next }));
  });

  app.post('/login', async (request, reply) => {
    const email = normalizeEmail(field(request.body, 'email'));
    const password = field(request.body, 'password');
    const next = safeNext(field(request.body, 'next'));

    const user = email && password ? await findUserByEmail(db, email) : null;
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return sendPage(reply, request, 401, 'Entrar', loginPage({ email, next, error: INVALID_LOGIN_MESSAGE }));
    }

    setSessionCookie(reply, await createSession(db, user.id));
    if (user.role === 'organizer') {
      return reply.redirect(next && next.startsWith('/org/') ? next : '/org/events', 303);
    }
    return reply.redirect(next ?? '/', 303);
  });

  app.get('/signup', async (request, reply) => {
    return sendPage(reply, request, 200, 'Criar conta', signupPage({}));
  });

  app.post('/signup', async (request, reply) => {
    const name = field(request.body, 'name').trim();
    const email = normalizeEmail(field(request.body, 'email'));
    const password = field(request.body, 'password');

    const errors: string[] = [];
    if (!name) errors.push('Informe seu nome');
    else if (name.length > 100) errors.push('O nome deve ter no máximo 100 caracteres');
    if (!EMAIL_RE.test(email) || email.length > 254) errors.push('Informe um e-mail válido');
    if (password.length < MIN_PASSWORD_LENGTH) {
      errors.push(`A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres`);
    }
    if (errors.length) {
      return sendPage(reply, request, 422, 'Criar conta', signupPage({ name, email, errors }));
    }

    const user = await createUser(db, {
      name,
      email,
      passwordHash: await hashPassword(password),
      role: 'participant',
    });
    if (!user) {
      return sendPage(reply, request, 409, 'Criar conta', signupPage({ name, email, errors: [DUPLICATE_EMAIL_MESSAGE] }));
    }

    setSessionCookie(reply, await createSession(db, user.id));
    return reply.redirect('/', 303);
  });

  app.post('/logout', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await deleteSession(db, token);
    clearSessionCookie(reply);
    return reply.redirect('/', 303);
  });
};
