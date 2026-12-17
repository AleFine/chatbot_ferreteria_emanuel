import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../src/config/env.js';

const validEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  LOG_LEVEL: 'warn',
  TRUST_PROXY: 'loopback',
  DB_HOST: 'db.internal',
  DB_PORT: '3307',
  DB_NAME: 'ferreteria',
  DB_USER: 'ferreteria_app',
  DB_PASSWORD: 'db-password-value',
  DB_CONNECTION_LIMIT: '5',
  QDRANT_URL: 'http://127.0.0.1:6333',
  QDRANT_API_KEY: 'qdrant-key-value',
};

function omit(source, keys) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));
}

describe('loadConfig', () => {
  it('construye una configuración anidada con valores convertidos', () => {
    const config = loadConfig(validEnv);

    expect(config).toEqual({
      nodeEnv: 'test',
      isDevelopment: false,
      port: 4000,
      logLevel: 'warn',
      trustProxy: 'loopback',
      exposeErrorStack: false,
      db: {
        host: 'db.internal',
        port: 3307,
        name: 'ferreteria',
        user: 'ferreteria_app',
        password: 'db-password-value',
        connectionLimit: 5,
      },
      qdrant: { url: 'http://127.0.0.1:6333', apiKey: 'qdrant-key-value' },
    });
  });

  it('aplica valores por defecto a las variables opcionales', () => {
    const config = loadConfig(
      omit(validEnv, [
        'NODE_ENV',
        'PORT',
        'LOG_LEVEL',
        'TRUST_PROXY',
        'DB_HOST',
        'DB_PORT',
        'DB_CONNECTION_LIMIT',
      ]),
    );

    expect(config).toMatchObject({
      nodeEnv: 'development',
      isDevelopment: true,
      port: 3000,
      logLevel: 'info',
      trustProxy: false,
      exposeErrorStack: false,
      db: { host: '127.0.0.1', port: 3306, connectionLimit: 10 },
    });
  });

  it.each([
    ['true', true],
    ['false', false],
  ])('interpreta EXPOSE_ERROR_STACK=%s', (value, expected) => {
    expect(loadConfig({ ...validEnv, EXPOSE_ERROR_STACK: value }).exposeErrorStack).toBe(expected);
  });

  it('rechaza valores de EXPOSE_ERROR_STACK que no sean true o false', () => {
    expect(() => loadConfig({ ...validEnv, EXPOSE_ERROR_STACK: 'yes' })).toThrow(
      /EXPOSE_ERROR_STACK/,
    );
  });

  it.each([
    ['true', true],
    ['false', false],
    ['2', 2],
    ['10.0.0.0/8, loopback', '10.0.0.0/8, loopback'],
  ])('interpreta TRUST_PROXY=%s', (value, expected) => {
    expect(loadConfig({ ...validEnv, TRUST_PROXY: value }).trustProxy).toEqual(expected);
  });

  it('devuelve un objeto congelado en todos sus niveles', () => {
    const config = loadConfig(validEnv);

    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.db)).toBe(true);
    expect(Object.isFrozen(config.qdrant)).toBe(true);
  });

  it('lista las variables faltantes', () => {
    const incomplete = omit(validEnv, ['DB_PASSWORD', 'QDRANT_API_KEY']);

    expect(() => loadConfig(incomplete)).toThrow(/DB_PASSWORD/);
    expect(() => loadConfig(incomplete)).toThrow(/QDRANT_API_KEY/);
  });

  it('lista las variables inválidas sin exponer sus valores', () => {
    const env = {
      ...validEnv,
      PORT: 'puerto-secreto',
      NODE_ENV: 'entorno-secreto',
      QDRANT_URL: 'ftp://host-secreto',
    };

    let error;
    try {
      loadConfig(env);
    } catch (err) {
      error = err;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/PORT/);
    expect(error.message).toMatch(/NODE_ENV/);
    expect(error.message).toMatch(/QDRANT_URL/);
    expect(error.message).not.toMatch(/puerto-secreto|entorno-secreto|host-secreto/);
    expect(error.message).not.toMatch(/db-password-value|qdrant-key-value/);
  });
});
