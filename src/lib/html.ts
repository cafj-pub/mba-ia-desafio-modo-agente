/**
 * HTML server-rendered com escape por padrão.
 *
 * - `escapeHtml(v)`: escapa &, <, >, ", ' (null/undefined → '').
 * - html`...`: template tag; toda interpolação é escapada, exceto `SafeHtml`
 *   (resultado de outro html`` ou de `raw()`); arrays são concatenados item a item.
 * - `raw(s)`: marca uma string como HTML confiável (use só com HTML gerado pelo próprio código).
 * - `layout({ title, body, user, status? })`: página completa com <nav>; `body` string é tratada
 *   como HTML confiável (normalmente vem de html``).
 */
import type { User } from '../auth/types.js';

export class SafeHtml {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

export function raw(value: string): SafeHtml {
  return new SafeHtml(value);
}

function renderValue(value: unknown): string {
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(renderValue).join('');
  if (value === false || value === null || value === undefined) return '';
  return escapeHtml(value);
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) {
    out += renderValue(values[i]) + (strings[i + 1] ?? '');
  }
  return new SafeHtml(out);
}

export type LayoutOptions = {
  title: string;
  body: SafeHtml | string;
  user: User | null;
};

function nav(user: User | null): SafeHtml {
  const links: SafeHtml[] = [html`<a href="/">Vitrine</a>`];
  if (user?.role === 'participant') links.push(html`<a href="/my/tickets">Meus ingressos</a>`);
  if (user?.role === 'organizer') links.push(html`<a href="/org/events">Meus eventos</a>`);
  const account = user
    ? html`<span class="user-name">${user.name}</span>
        <form method="post" action="/logout" class="inline"><button type="submit">Sair</button></form>`
    : html`<a href="/login">Entrar</a> <a href="/signup">Criar conta</a>`;
  return html`<nav><div class="links">${links}</div><div class="account">${account}</div></nav>`;
}

const STYLE = `
  body { font-family: system-ui, sans-serif; margin: 0; color: #1d1d1f; background: #fafafa; }
  nav { display: flex; justify-content: space-between; align-items: center; gap: 1rem;
        padding: .75rem 1.5rem; background: #222; color: #fff; }
  nav a { color: #fff; margin-right: 1rem; text-decoration: none; }
  nav .account { display: flex; align-items: center; gap: .75rem; }
  main { max-width: 960px; margin: 1.5rem auto; padding: 0 1.5rem; }
  form.inline { display: inline; margin: 0; }
  label { display: block; margin: .5rem 0 .25rem; }
  input, select, button { font: inherit; padding: .35rem .5rem; }
  .error { color: #b00020; background: #fde7ea; padding: .5rem .75rem; border-radius: 4px; }
  .notice { color: #0b5d1e; background: #e3f6e8; padding: .5rem .75rem; border-radius: 4px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: .4rem .5rem; border-bottom: 1px solid #ddd; }
`;

export function layout({ title, body, user }: LayoutOptions): string {
  const content = body instanceof SafeHtml ? body : raw(body);
  return html`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Catraca</title>
<style>${raw(STYLE)}</style>
</head>
<body>
${nav(user)}
<main>
${content}
</main>
</body>
</html>`.value;
}
