import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';

const config = loadConfig({
  NODE_ENV: 'test',
  DB_NAME: 'ferreteria',
  DB_USER: 'ferreteria_app',
  DB_PASSWORD: 'test-password',
  QDRANT_URL: 'http://127.0.0.1:6333',
  QDRANT_API_KEY: 'test-api-key',
});

const logger = pino({ level: 'silent' });

const passingCheck = (name) => ({ name, check: async () => {} });

function buildApp(healthChecks = [passingCheck('mysql'), passingCheck('qdrant')]) {
  return createApp({ config, logger, healthChecks, healthCheckTimeoutMs: 50 });
}

describe('GET /health', () => {
  it('responde 200 con estado y tiempo activo', async () => {
    const response = await request(buildApp()).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', uptime: expect.any(Number) });
  });
});

describe('GET /health/ready', () => {
  it('responde 200 cuando todos los chequeos pasan', async () => {
    const response = await request(buildApp()).get('/health/ready');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ready', checks: { mysql: 'up', qdrant: 'up' } });
  });

  it('responde 503 cuando un chequeo falla', async () => {
    const failing = {
      name: 'qdrant',
      check: async () => {
        throw new Error('sin conexión');
      },
    };
    const response = await request(buildApp([passingCheck('mysql'), failing])).get('/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'not_ready',
      checks: { mysql: 'up', qdrant: 'down' },
    });
  });

  it('responde 503 cuando un chequeo excede el tiempo límite', async () => {
    const hanging = { name: 'mysql', check: () => new Promise(() => {}) };
    const response = await request(buildApp([hanging, passingCheck('qdrant')])).get(
      '/health/ready',
    );

    expect(response.status).toBe(503);
    expect(response.body.checks).toEqual({ mysql: 'down', qdrant: 'up' });
  });
});

describe('manejo de errores de la aplicación', () => {
  it('responde 404 con el formato de error y el requestId', async () => {
    const response = await request(buildApp()).get('/no-existe');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
        requestId: response.headers['x-request-id'],
      },
    });
    expect(response.body.error.requestId).toEqual(expect.any(String));
  });

  it('responde 400 INVALID_JSON ante un cuerpo JSON malformado', async () => {
    const response = await request(buildApp())
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{"text": ');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });

  it('responde 413 PAYLOAD_TOO_LARGE cuando el cuerpo supera el límite', async () => {
    const response = await request(buildApp())
      .post('/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'a'.repeat(110 * 1024) }));

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('x-request-id', () => {
  it('reutiliza el identificador entrante cuando es seguro', async () => {
    const response = await request(buildApp())
      .get('/no-existe')
      .set('X-Request-Id', 'abc-123_DEF.4');

    expect(response.headers['x-request-id']).toBe('abc-123_DEF.4');
    expect(response.body.error.requestId).toBe('abc-123_DEF.4');
  });

  it('genera un identificador nuevo cuando el entrante no es seguro', async () => {
    const response = await request(buildApp()).get('/health').set('X-Request-Id', 'a b<script>');

    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });
});
