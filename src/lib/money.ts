/**
 * Converte valor digitado em reais para centavos.
 * Aceita "150", "150,5", "150,00", "150.00", "1.234,50", "1234.5", "R$ 150,00".
 * Retorna null se inválido (vazio, negativo, mais de 2 casas decimais, lixo).
 */
export function parseBRL(input: string | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  let s = String(input).trim().replace(/^R\$\s*/i, '');
  if (s === '') return null;
  let intPart: string;
  let decPart = '';
  if (s.includes(',')) {
    // vírgula decimal; pontos só como separador de milhar
    const m = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/.exec(s);
    if (!m) return null;
    intPart = m[1]!.replace(/\./g, '');
    decPart = m[2]!;
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    [intPart, decPart] = s.split('.') as [string, string];
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    intPart = s.replace(/\./g, '');
  } else if (/^\d+$/.test(s)) {
    intPart = s;
  } else {
    return null;
  }
  const cents = Number(intPart) * 100 + Number(decPart.padEnd(2, '0') || '0');
  return Number.isSafeInteger(cents) ? cents : null;
}

/** formatBRL(123450) → "R$ 1.234,50". */
export function formatBRL(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const reais = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavos = (abs % 100).toString().padStart(2, '0');
  return `${negative ? '-' : ''}R$ ${reais},${centavos}`;
}
