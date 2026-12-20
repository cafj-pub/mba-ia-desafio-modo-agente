import { describe, expect, it } from 'vitest';
import { isValidCardNumber, normalizeCardNumber, simulateGateway } from '../src/purchases/gateway.js';

const card = (suffix: string) => `400000000000${suffix}`;

describe('F03 gateway simulado (R08)', () => {
  it('0001 aprova e 0002 recusa em 2000–4500 ms', () => {
    for (const r of [0, 0.5, 0.999999]) {
      const a = simulateGateway(card('0001'), 1, () => r);
      expect(a.approve).toBe(true);
      expect(a.delayMs).toBeGreaterThanOrEqual(2000);
      expect(a.delayMs).toBeLessThanOrEqual(4500);
      const d = simulateGateway(card('0002'), 1, () => r);
      expect(d.approve).toBe(false);
      expect(d.delayMs).toBeGreaterThanOrEqual(2000);
      expect(d.delayMs).toBeLessThanOrEqual(4500);
    }
  });

  it('0003 aprova e 0004 recusa em 30000–39000 ms', () => {
    for (const r of [0, 0.5, 0.999999]) {
      const a = simulateGateway(card('0003'), 1, () => r);
      expect(a.approve).toBe(true);
      expect(a.delayMs).toBeGreaterThanOrEqual(30000);
      expect(a.delayMs).toBeLessThanOrEqual(39000);
      const d = simulateGateway(card('0004'), 1, () => r);
      expect(d.approve).toBe(false);
      expect(d.delayMs).toBeGreaterThanOrEqual(30000);
      expect(d.delayMs).toBeLessThanOrEqual(39000);
    }
  });

  it('outros finais recusam em 2000–4500 ms', () => {
    for (const s of ['9999', '0000', '0005', '1001']) {
      const g = simulateGateway(card(s), 1, () => 0.3);
      expect(g.approve).toBe(false);
      expect(g.delayMs).toBeGreaterThanOrEqual(2000);
      expect(g.delayMs).toBeLessThanOrEqual(4500);
    }
  });

  it('a escala multiplica o atraso', () => {
    expect(simulateGateway(card('0001'), 0.01, () => 0).delayMs).toBe(20);
    expect(simulateGateway(card('0003'), 0.01, () => 0).delayMs).toBe(300);
    expect(simulateGateway(card('0001'), 0, () => 0.7).delayMs).toBe(0);
  });

  it('cartão válido tem exatamente 16 dígitos', () => {
    expect(isValidCardNumber('4000000000000001')).toBe(true);
    expect(isValidCardNumber('123')).toBe(false);
    expect(isValidCardNumber('40000000000000011')).toBe(false);
    expect(isValidCardNumber('400000000000000a')).toBe(false);
    expect(isValidCardNumber(undefined)).toBe(false);
    expect(normalizeCardNumber(' 4000 0000 0000 0001 ')).toBe('4000000000000001');
  });
});
