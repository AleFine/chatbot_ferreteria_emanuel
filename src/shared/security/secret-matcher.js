import { createHash, timingSafeEqual } from 'node:crypto';

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest();

// Compara contra un secreto en tiempo constante; los hashes, de largo fijo, no revelan su longitud.
export function createSecretMatcher(secret) {
  const expectedHash = sha256(secret);
  return (candidate) =>
    typeof candidate === 'string' && timingSafeEqual(sha256(candidate), expectedHash);
}
