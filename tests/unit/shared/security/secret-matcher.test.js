import { describe, expect, it } from 'vitest';
import { createSecretMatcher } from '../../../../src/shared/security/secret-matcher.js';

describe('createSecretMatcher', () => {
  const matches = createSecretMatcher('token-de-verificacion');

  it('acepta el mismo secreto', () => {
    expect(matches('token-de-verificacion')).toBe(true);
  });

  it.each([
    ['de otra longitud', 'token'],
    ['de la misma longitud', 'token-de-verificacioN'],
    ['vacío', ''],
  ])('rechaza un valor %s', (_, candidate) => {
    expect(matches(candidate)).toBe(false);
  });

  it.each([undefined, null, ['token-de-verificacion'], 123])(
    'rechaza valores que no son texto (%j)',
    (candidate) => {
      expect(matches(candidate)).toBe(false);
    },
  );
});
