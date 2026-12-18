import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createInProcessDispatcher } from '../../src/shared/concurrency/in-process-dispatcher.js';
import { buildApiApp, createFakeApi, createLogCapture, TEST_API_KEY } from './helpers/api-app.js';
import { MESSENGER_ENV, postWebhook, textWebhook } from './helpers/messenger.js';
import { createFakeLogger } from '../unit/helpers/fake-logger.js';

const PSID = '7001002003004005';

function buildApp({ env = MESSENGER_ENV, processEvent = vi.fn(async () => {}), logger, api } = {}) {
  const dispatcher = createInProcessDispatcher({ logger: createFakeLogger() });
  const app = buildApiApp({ env, logger, api, messenger: { processEvent, dispatcher } });
  return { app, processEvent, dispatcher };
}

const verification = (overrides = {}) => ({
  'hub.mode': 'subscribe',
  'hub.verify_token': MESSENGER_ENV.META_VERIFY_TOKEN,
  'hub.challenge': '1158201444',
  ...overrides,
});

describe('GET /webhooks/messenger', () => {
  it('responde 200 con el challenge en texto plano si el token coincide', async () => {
    const response = await request(buildApp().app).get('/webhooks/messenger').query(verification());

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/plain/);
    expect(response.text).toBe('1158201444');
  });

  it.each([
    ['un token distinto', { 'hub.verify_token': 'otro-token' }],
    ['un token de la misma longitud', { 'hub.verify_token': 'token-de-verificacion-de-pruebA' }],
    ['otro hub.mode', { 'hub.mode': 'unsubscribe' }],
    ['sin token', { 'hub.verify_token': undefined }],
    ['sin challenge', { 'hub.challenge': undefined }],
  ])('responde 403 con %s', async (_, overrides) => {
    const response = await request(buildApp().app)
      .get('/webhooks/messenger')
      .query(verification(overrides));

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('WEBHOOK_VERIFICATION_FAILED');
    expect(response.text).not.toContain('1158201444');
  });

  it('responde 503 MESSENGER_NOT_CONFIGURED sin META_VERIFY_TOKEN', async () => {
    const { app } = buildApp({ env: { ...MESSENGER_ENV, META_VERIFY_TOKEN: '' } });

    const response = await request(app).get('/webhooks/messenger').query(verification());

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('MESSENGER_NOT_CONFIGURED');
  });

  it('no registra el token de verificación', async () => {
    const { logger, lines } = createLogCapture();
    const { app } = buildApp({ logger });

    await request(app).get('/webhooks/messenger').query(verification());
    await request(app)
      .get('/webhooks/messenger')
      .query(verification({ 'hub.verify_token': 'token-incorrecto-registrado' }));

    const output = lines.join('');
    expect(output).toContain('/webhooks/messenger');
    expect(output).not.toContain(MESSENGER_ENV.META_VERIFY_TOKEN);
    expect(output).not.toContain('token-incorrecto-registrado');
  });
});

describe('POST /webhooks/messenger', () => {
  it('responde 200 de inmediato y despacha los eventos en segundo plano', async () => {
    const processEvent = vi.fn(() => new Promise(() => {}));
    const { app, dispatcher } = buildApp({ processEvent });
    const body = textWebhook(
      { psid: PSID, mid: 'm_1', text: '¿Tienen taladros?' },
      { psid: PSID, mid: 'm_2', text: 'y brochas' },
    );

    const response = await postWebhook(request(app), body);

    expect(response.status).toBe(200);
    expect(response.text).toBe('EVENT_RECEIVED');
    await vi.waitFor(() => expect(processEvent).toHaveBeenCalledTimes(2));
    expect(processEvent.mock.calls.map(([event]) => event)).toEqual([
      {
        type: 'message',
        psid: PSID,
        mid: 'm_1',
        text: '¿Tienen taladros?',
        timestamp: 1765990000000,
      },
      { type: 'message', psid: PSID, mid: 'm_2', text: 'y brochas', timestamp: 1765990000000 },
    ]);
    expect(dispatcher.size).toBe(2);
  });

  it('valida la firma sobre los bytes recibidos, con los caracteres no ASCII escapados', async () => {
    const { app, processEvent, dispatcher } = buildApp();

    const response = await postWebhook(
      request(app),
      textWebhook({ psid: PSID, mid: 'm_3', text: 'Ñandú, ¿qué tal? 🔨' }),
    );
    await dispatcher.drain({ timeoutMs: 100 });

    expect(response.status).toBe(200);
    expect(processEvent).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Ñandú, ¿qué tal? 🔨' }),
    );
  });

  it('responde 200 sin despachar nada si el lote no trae eventos atendibles', async () => {
    const { app, processEvent, dispatcher } = buildApp();
    const body = {
      object: 'page',
      entry: [{ id: '1', messaging: [{ sender: { id: PSID }, read: { watermark: 1 } }] }],
    };

    const response = await postWebhook(request(app), body);
    await dispatcher.drain({ timeoutMs: 100 });

    expect(response.status).toBe(200);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['sin la cabecera de firma', null, 'Falta la cabecera X-Hub-Signature-256'],
    ['con una firma inválida', `sha256=${'0'.repeat(64)}`, 'no es válida'],
    ['con otro prefijo', `sha1=${'0'.repeat(40)}`, 'no es válida'],
  ])('responde 403 %s y registra un warn sin el cuerpo', async (_, signature, message) => {
    const { logger, lines } = createLogCapture();
    const { app, processEvent, dispatcher } = buildApp({ logger });

    const response = await postWebhook(
      request(app),
      textWebhook({ psid: PSID, mid: 'm_4', text: 'Mi celular es 987654321' }),
      { signature },
    );
    await dispatcher.drain({ timeoutMs: 100 });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('INVALID_SIGNATURE');
    expect(response.body.error.message).toContain(message);
    expect(processEvent).not.toHaveBeenCalled();
    const warnings = lines.map((line) => JSON.parse(line)).filter((entry) => entry.level === 40);
    expect(warnings.some((entry) => entry.code === 'INVALID_SIGNATURE')).toBe(true);
    expect(lines.join('')).not.toMatch(/987654321|m_4/);
  });

  it('responde 403 si el cuerpo llega con otro Content-Type', async () => {
    const { app, processEvent } = buildApp();

    const response = await postWebhook(request(app), textWebhook({ psid: PSID, mid: 'm_5' }), {
      contentType: 'text/plain',
    });

    expect(response.status).toBe(403);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it('responde 404 si el JSON firmado no corresponde a una página', async () => {
    const { app, processEvent } = buildApp();

    const response = await postWebhook(request(app), { object: 'instagram', entry: [] });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(processEvent).not.toHaveBeenCalled();
  });

  it('responde 400 INVALID_JSON si el cuerpo firmado no es JSON', async () => {
    const { app } = buildApp();

    const response = await postWebhook(request(app), '{"object": ');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });

  it('responde 413 si el cuerpo supera META_WEBHOOK_BODY_LIMIT', async () => {
    const { app } = buildApp({ env: { ...MESSENGER_ENV, META_WEBHOOK_BODY_LIMIT: '1kb' } });

    const response = await postWebhook(
      request(app),
      textWebhook({ psid: PSID, mid: 'm_6', text: 'a'.repeat(2048) }),
    );

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it.each([
    ['sin ninguna variable de Meta', {}],
    ['sin META_APP_SECRET', { ...MESSENGER_ENV, META_APP_SECRET: '' }],
    ['sin META_PAGE_ACCESS_TOKEN', { ...MESSENGER_ENV, META_PAGE_ACCESS_TOKEN: '' }],
  ])('responde 503 MESSENGER_NOT_CONFIGURED %s', async (_, env) => {
    const { app, processEvent } = buildApp({ env });

    const response = await postWebhook(request(app), textWebhook({ psid: PSID, mid: 'm_7' }));

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('MESSENGER_NOT_CONFIGURED');
    expect(processEvent).not.toHaveBeenCalled();
  });

  it('mantiene disponible el resto de la aplicación sin configuración de Meta', async () => {
    const { app } = buildApp({ env: {} });

    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/api/v1/products').set('X-API-Key', TEST_API_KEY)).status).toBe(
      200,
    );
  });
});

describe('aislamiento entre el webhook y /api/v1', () => {
  it('el webhook no exige X-API-Key ni pasa por express.json de /api', async () => {
    const api = createFakeApi();
    const { app, processEvent, dispatcher } = buildApp({ api });

    const response = await postWebhook(
      request(app),
      textWebhook({ psid: PSID, mid: 'm_8', text: 'hola' }),
    );
    await dispatcher.drain({ timeoutMs: 100 });

    expect(response.status).toBe(200);
    expect(processEvent).toHaveBeenCalledTimes(1);
    expect(api.handleIncomingMessage).not.toHaveBeenCalled();
  });

  it('/api/v1 sigue interpretando JSON sin el parser crudo del webhook', async () => {
    const api = createFakeApi();
    const { app, processEvent } = buildApp({ api });

    const response = await request(app)
      .post('/api/v1/chat/messages')
      .set('X-API-Key', TEST_API_KEY)
      .send({ userId: 'cliente-1', text: 'hola' });

    expect(response.status).toBe(200);
    expect(api.handleIncomingMessage).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'api', externalUserId: 'cliente-1', text: 'hola' }),
    );
    expect(processEvent).not.toHaveBeenCalled();
  });
});
