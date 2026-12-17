import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApiApp, createFakeApi, createLogCapture, TEST_API_KEY } from './helpers/api-app.js';

const errorBody = (code, response) => ({
  error: { code, message: expect.any(String), requestId: response.headers['x-request-id'] },
});

describe('autenticación con X-API-Key', () => {
  it('responde 401 UNAUTHORIZED sin la cabecera', async () => {
    const response = await request(buildApiApp()).get('/api/v1/products');

    expect(response.status).toBe(401);
    expect(response.body).toEqual(errorBody('UNAUTHORIZED', response));
  });

  it.each([
    ['de distinta longitud', 'otra-clave'],
    ['de la misma longitud', `${TEST_API_KEY.slice(0, -1)}X`],
  ])('responde 401 UNAUTHORIZED con una clave incorrecta %s', async (_, apiKey) => {
    const response = await request(buildApiApp()).get('/api/v1/products').set('X-API-Key', apiKey);

    expect(response.status).toBe(401);
    expect(response.body).toEqual(errorBody('UNAUTHORIZED', response));
  });

  it('deja pasar la solicitud con la clave correcta', async () => {
    const response = await request(buildApiApp())
      .get('/api/v1/products')
      .set('X-API-Key', TEST_API_KEY);

    expect(response.status).toBe(200);
  });

  it('autentica antes de interpretar el cuerpo', async () => {
    const api = createFakeApi();
    const response = await request(buildApiApp({ api }))
      .post('/api/v1/chat/messages')
      .set('Content-Type', 'application/json')
      .send('{"userId": ');

    expect(response.status).toBe(401);
    expect(api.handleIncomingMessage).not.toHaveBeenCalled();
  });
});

describe('API sin API_KEY configurada', () => {
  it('responde 503 API_NOT_CONFIGURED en /api/v1 aunque se envíe una clave', async () => {
    const app = buildApiApp({ env: { API_KEY: '' } });

    const response = await request(app).get('/api/v1/orders').set('X-API-Key', TEST_API_KEY);

    expect(response.status).toBe(503);
    expect(response.body).toEqual(errorBody('API_NOT_CONFIGURED', response));
  });

  it('mantiene disponibles los endpoints de salud', async () => {
    const response = await request(buildApiApp({ env: { API_KEY: '' } })).get('/health');

    expect(response.status).toBe(200);
  });
});

describe('cuerpo de las solicitudes', () => {
  it('responde 400 INVALID_JSON ante un JSON malformado', async () => {
    const response = await request(buildApiApp())
      .post('/api/v1/chat/messages')
      .set('X-API-Key', TEST_API_KEY)
      .set('Content-Type', 'application/json')
      .send('{"userId": ');

    expect(response.status).toBe(400);
    expect(response.body).toEqual(errorBody('INVALID_JSON', response));
  });

  it('responde 413 PAYLOAD_TOO_LARGE cuando el cuerpo supera API_BODY_LIMIT', async () => {
    const api = createFakeApi();
    const response = await request(buildApiApp({ env: { API_BODY_LIMIT: '1kb' }, api }))
      .post('/api/v1/chat/messages')
      .set('X-API-Key', TEST_API_KEY)
      .send({ userId: 'u-1', text: 'a'.repeat(2048) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual(errorBody('PAYLOAD_TOO_LARGE', response));
    expect(api.handleIncomingMessage).not.toHaveBeenCalled();
  });
});

describe('límite de solicitudes', () => {
  it('responde 429 RATE_LIMITED al superar el límite general, también sin clave', async () => {
    const app = buildApiApp({ env: { API_RATE_LIMIT_MAX: '2' } });

    const first = await request(app).get('/api/v1/products').set('X-API-Key', TEST_API_KEY);
    const second = await request(app).get('/api/v1/orders');
    const third = await request(app).get('/api/v1/products').set('X-API-Key', TEST_API_KEY);

    expect(first.status).toBe(200);
    expect(first.headers.ratelimit).toEqual(expect.any(String));
    expect(second.status).toBe(401);
    expect(third.status).toBe(429);
    expect(third.body).toEqual(errorBody('RATE_LIMITED', third));
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('aplica a POST /chat/messages un límite propio más estricto', async () => {
    const api = createFakeApi();
    const app = buildApiApp({ env: { CHAT_RATE_LIMIT_MAX: '1' }, api });
    const send = () =>
      request(app)
        .post('/api/v1/chat/messages')
        .set('X-API-Key', TEST_API_KEY)
        .send({ userId: 'u-1', text: 'hola' });

    const first = await send();
    const second = await send();
    const other = await request(app).get('/api/v1/products').set('X-API-Key', TEST_API_KEY);

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('RATE_LIMITED');
    expect(other.status).toBe(200);
    expect(api.handleIncomingMessage).toHaveBeenCalledTimes(1);
  });
});

describe('logs de las solicitudes', () => {
  it('no registran el cuerpo ni la clave de API', async () => {
    const { logger, lines } = createLogCapture();
    const app = buildApiApp({ logger });
    const body = { userId: 'usuario-registrado', text: 'Mi celular es 987654321' };

    await request(app).post('/api/v1/chat/messages').set('X-API-Key', TEST_API_KEY).send(body);
    await request(app)
      .post('/api/v1/chat/messages')
      .set('X-API-Key', TEST_API_KEY)
      .send({ ...body, text: '' });
    await request(app).post('/api/v1/chat/messages').set('X-API-Key', 'clave-incorrecta-123');

    const output = lines.join('');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(output).toContain('/api/v1/chat/messages');
    expect(output).not.toMatch(/987654321|usuario-registrado|clave-incorrecta/);
    expect(output).not.toContain(TEST_API_KEY);
  });
});
