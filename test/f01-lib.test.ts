import { describe, expect, it } from 'vitest';
import { formatDateTimeBR, parseLocalDateTime, toInputValue, toIsoBrt } from '../src/lib/dates.js';
import { escapeHtml, html, layout, raw } from '../src/lib/html.js';
import { newId, newTicketCode } from '../src/lib/ids.js';
import { formatBRL, parseBRL } from '../src/lib/money.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { safeNext } from '../src/auth/routes.js';

describe('lib/html', () => {
  it('escapeHtml escapa caracteres especiais e trata null/undefined', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });

  it('html`` escapa interpolações, mas não SafeHtml aninhado nem raw()', () => {
    const name = '<script>alert(1)</script>';
    const inner = html`<b>${name}</b>`;
    const out = html`<p>${inner}${raw('<i>ok</i>')}${[html`<span>1</span>`, '<2>']}${false}${null}</p>`.toString();
    expect(out).toBe('<p><b>&lt;script&gt;alert(1)&lt;/script&gt;</b><i>ok</i><span>1</span>&lt;2&gt;</p>');
  });

  it('layout mostra Entrar/Criar conta para visitante', () => {
    const page = layout({ title: 'T', body: html`<h1>Oi</h1>`, user: null });
    expect(page).toContain('<!doctype html>');
    expect(page).toContain('<title>T · Catraca</title>');
    expect(page).toContain('Entrar');
    expect(page).toContain('Criar conta');
    expect(page).not.toContain('Sair');
  });

  it('layout mostra nome escapado, Sair e o link do papel', () => {
    const org = layout({ title: 'T', body: '', user: { id: 'u', name: 'Ana <x>', email: 'a@b.c', role: 'organizer' } });
    expect(org).toContain('Ana &lt;x&gt;');
    expect(org).toContain('Sair');
    expect(org).toContain('href="/org/events"');
    expect(org).not.toContain('href="/my/tickets"');
    const part = layout({ title: 'T', body: '', user: { id: 'u', name: 'Bia', email: 'b@b.c', role: 'participant' } });
    expect(part).toContain('href="/my/tickets"');
    expect(part).not.toContain('href="/org/events"');
  });
});

describe('lib/ids', () => {
  it('newId gera prefixo + 10 chars base36', () => {
    expect(newId('evt')).toMatch(/^evt_[a-z0-9]{10}$/);
    expect(newId('tkt_')).toMatch(/^tkt_[a-z0-9]{10}$/);
    expect(new Set(Array.from({ length: 200 }, () => newId('usr'))).size).toBe(200);
  });

  it('newTicketCode gera 8 chars do alfabeto sem ambíguos', () => {
    for (let i = 0; i < 200; i++) expect(newTicketCode()).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  });
});

describe('lib/money', () => {
  it.each([
    ['150', 15000],
    ['150,00', 15000],
    ['150.00', 15000],
    ['150,5', 15050],
    ['0,99', 99],
    ['1.234,50', 123450],
    ['1234.5', 123450],
    ['1.234', 123400],
    ['R$ 35,00', 3500],
    [' 20 ', 2000],
  ])('parseBRL(%j) = %d', (input, cents) => {
    expect(parseBRL(input)).toBe(cents);
  });

  it.each(['', 'abc', '-10', '10,999', '1,2,3', '12.345.6', null, undefined])('parseBRL(%j) é inválido', (input) => {
    expect(parseBRL(input as string)).toBeNull();
  });

  it('formatBRL', () => {
    expect(formatBRL(123450)).toBe('R$ 1.234,50');
    expect(formatBRL(35000)).toBe('R$ 350,00');
    expect(formatBRL(5)).toBe('R$ 0,05');
    expect(formatBRL(0)).toBe('R$ 0,00');
    expect(formatBRL(123456789)).toBe('R$ 1.234.567,89');
  });
});

describe('lib/dates', () => {
  it('parseLocalDateTime interpreta em UTC-03:00', () => {
    const d = parseLocalDateTime('2026-12-05T21:00');
    expect(d?.toISOString()).toBe('2026-12-06T00:00:00.000Z');
    expect(parseLocalDateTime('2026-12-05T21:00:30')?.toISOString()).toBe('2026-12-06T00:00:30.000Z');
  });

  it.each(['', 'amanhã', '2026-02-30T10:00', '2026-13-01T10:00', '2026-12-05 21:00', '2026-12-05T24:00', null])(
    'parseLocalDateTime(%j) é inválido',
    (input) => {
      expect(parseLocalDateTime(input as string)).toBeNull();
    },
  );

  it('toIsoBrt, toInputValue e formatDateTimeBR fazem o caminho inverso', () => {
    const d = new Date('2026-12-06T00:00:00.000Z');
    expect(toIsoBrt(d)).toBe('2026-12-05T21:00:00-03:00');
    expect(toInputValue(d)).toBe('2026-12-05T21:00');
    expect(formatDateTimeBR(d)).toBe('05/12/2026 21:00');
    expect(parseLocalDateTime(toInputValue(d))?.getTime()).toBe(d.getTime());
  });
});

describe('auth/password', () => {
  it('hash no formato scrypt$salt$hash e verificação', async () => {
    const h = await hashPassword('segredo1');
    expect(h).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(await verifyPassword('segredo1', h)).toBe(true);
    expect(await verifyPassword('segredo2', h)).toBe(false);
    expect(await verifyPassword('segredo1', 'lixo')).toBe(false);
    expect(await hashPassword('segredo1')).not.toBe(h); // salt aleatório
  });
});

describe('auth/safeNext', () => {
  it('aceita só caminhos relativos do próprio site', () => {
    expect(safeNext('/events/evt_1')).toBe('/events/evt_1');
    expect(safeNext('//evil.com')).toBeNull();
    expect(safeNext('/\\evil.com')).toBeNull();
    expect(safeNext('https://evil.com')).toBeNull();
    expect(safeNext('')).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});
