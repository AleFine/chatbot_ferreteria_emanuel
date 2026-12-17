import { randomBytes } from 'node:crypto';

export const ORDER_CODE_PREFIX = 'FE-';
export const ORDER_CODE_LENGTH = 6;
// Sin 0, O, 1 ni I para que el código se pueda dictar sin confusiones. Son 32 símbolos.
export const ORDER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ORDER_CODE_PATTERN = /^FE-[A-HJ-NP-Z2-9]{6}$/;

// 256 es múltiplo de 32, así que byte % 32 elige cada símbolo con la misma probabilidad.
export function generateOrderCode(random = randomBytes) {
  const bytes = random(ORDER_CODE_LENGTH);
  let code = '';
  for (const byte of bytes) code += ORDER_CODE_ALPHABET[byte % ORDER_CODE_ALPHABET.length];
  return `${ORDER_CODE_PREFIX}${code}`;
}
