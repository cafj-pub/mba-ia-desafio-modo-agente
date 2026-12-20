import { randomBytes } from 'node:crypto';

const BASE36 = 'abcdefghijklmnopqrstuvwxyz0123456789';
const TICKET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 símbolos, sem 0/O/1/I

/** Escolhe `length` símbolos de `alphabet` de forma uniforme (rejection sampling). */
function randomString(alphabet: string, length: number): string {
  const limit = 256 - (256 % alphabet.length);
  let out = '';
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte >= limit) continue;
      out += alphabet[byte % alphabet.length];
      if (out.length === length) break;
    }
  }
  return out;
}

/** newId('evt') → "evt_k3j9x0a2mq" (prefixo + "_" + 10 chars base36). */
export function newId(prefix: string): string {
  const p = prefix.endsWith('_') ? prefix.slice(0, -1) : prefix;
  return `${p}_${randomString(BASE36, 10)}`;
}

/** Código de ingresso: 8 chars de ABCDEFGHJKLMNPQRSTUVWXYZ23456789. */
export function newTicketCode(): string {
  return randomString(TICKET_ALPHABET, 8);
}

export const TICKET_CODE_ALPHABET = TICKET_ALPHABET;
