import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isDuplicateKeyError, sslOptions } from '../../../../src/shared/db/mysql.js';

describe('sslOptions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mysql-ssl-'));
  const caPath = join(dir, 'ca.pem');
  writeFileSync(caPath, 'contenido-ca');

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('no usa TLS en modo disabled', () => {
    expect(sslOptions({ mode: 'disabled' })).toBeUndefined();
  });

  it('cifra sin validar el certificado en modo required', () => {
    expect(sslOptions({ mode: 'required' })).toEqual({ rejectUnauthorized: false });
  });

  it('usa el modo required por defecto', () => {
    expect(sslOptions()).toEqual({ rejectUnauthorized: false });
  });

  it('valida certificado y host en modo verify_identity', () => {
    expect(sslOptions({ mode: 'verify_identity' })).toEqual({
      rejectUnauthorized: true,
      verifyIdentity: true,
    });
  });

  it('carga la CA indicada en modo verify_identity', () => {
    expect(sslOptions({ mode: 'verify_identity', caPath })).toEqual({
      rejectUnauthorized: true,
      verifyIdentity: true,
      ca: 'contenido-ca',
    });
  });
});

describe('isDuplicateKeyError', () => {
  const duplicate = (key) => ({
    code: 'ER_DUP_ENTRY',
    sqlMessage: `Duplicate entry 'x' for key '${key}'`,
  });

  it('reconoce cualquier duplicado si no se indica el índice', () => {
    expect(isDuplicateKeyError(duplicate('orders.uq_orders_code'))).toBe(true);
    expect(isDuplicateKeyError({ code: 'ER_LOCK_DEADLOCK' })).toBe(false);
    expect(isDuplicateKeyError(undefined)).toBe(false);
  });

  it('distingue el índice único que se violó', () => {
    const error = duplicate('orders.uq_orders_code');

    expect(isDuplicateKeyError(error, 'uq_orders_code')).toBe(true);
    expect(isDuplicateKeyError(error, 'uq_orders_conversation_content_hash')).toBe(false);
    expect(isDuplicateKeyError(duplicate('uq_orders_code'), 'uq_orders_code')).toBe(true);
  });
});
