/**
 * Datas do produto são de Brasília, fixas em UTC−03:00 (sem horário de verão).
 */
const OFFSET_MS = 3 * 60 * 60 * 1000;

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

/** Partes de calendário da data no fuso UTC−03:00. */
function brtParts(date: Date) {
  const d = new Date(date.getTime() - OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/**
 * "2026-12-05T21:00" (valor de <input type="datetime-local">, segundos opcionais)
 * interpretado em UTC−03:00 → Date. Retorna null se inválido.
 */
export function parseLocalDateTime(input: string | null | undefined): Date | null {
  if (!input) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(input).trim());
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map((v) => Number(v ?? 0)) as number[];
  if (month! < 1 || month! > 12 || hour! > 23 || minute! > 59 || second! > 59) return null;
  const utc = Date.UTC(year!, month! - 1, day!, hour!, minute!, second!);
  const check = new Date(utc);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month! - 1) return null; // ex.: 31/02
  return new Date(utc + OFFSET_MS);
}

/** Date → "2026-12-05T21:00:00-03:00". */
export function toIsoBrt(date: Date): string {
  const p = brtParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}-03:00`;
}

/** Date → "2026-12-05T21:00" (para value de <input type="datetime-local">). */
export function toInputValue(date: Date): string {
  const p = brtParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Date → "05/12/2026 21:00" (exibição). */
export function formatDateTimeBR(date: Date): string {
  const p = brtParts(date);
  return `${pad(p.day)}/${pad(p.month)}/${p.year} ${pad(p.hour)}:${pad(p.minute)}`;
}
