import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createGraphApiClient } from '../../../../../src/modules/channels/messenger/infrastructure/graph-api-client.js';
import {
  createMessengerPageApi,
  createTokenInspector,
} from '../../../../../src/modules/channels/messenger/infrastructure/messenger-page-api.js';
import { createMessengerSendApi } from '../../../../../src/modules/channels/messenger/infrastructure/messenger-send-api.js';
import { AppError, ExternalServiceError } from '../../../../../src/shared/errors/index.js';
import { createLogger } from '../../../../../src/shared/logger.js';
import { createFakeFetch } from '../../../helpers/fake-fetch.js';
import { createFakeLogger } from '../../../helpers/fake-logger.js';

const ACCESS_TOKEN = 'EAAtoken-de-pagina-secreto-123';
const APP_SECRET = 'app-secret-de-prueba';
const PSID = '7001002003004005';
const APP_SECRET_PROOF = createHmac('sha256', APP_SECRET).update(ACCESS_TOKEN).digest('hex');

function graphError(status, error) {
  return {
    status,
    body: { error: { message: 'Error de Graph', fbtrace_id: 'trace-123', ...error } },
  };
}

function setup(script, overrides = {}) {
  const fakeFetch = createFakeFetch(script);
  const sleep = vi.fn(async () => {});
  const logger = overrides.logger ?? createFakeLogger();
  const graphApi = createGraphApiClient({
    accessToken: ACCESS_TOKEN,
    appSecret: APP_SECRET,
    version: 'v27.0',
    timeoutMs: 5000,
    maxRetries: 2,
    logger,
    fetch: fakeFetch.fetch,
    sleep,
    ...overrides,
  });
  return { graphApi, requests: fakeFetch.requests, sleep, logger };
}

async function captureError(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('Se esperaba un error');
}

describe('createGraphApiClient: forma de las solicitudes', () => {
  it('envía el token en la cabecera Authorization y appsecret_proof en la URL', async () => {
    const { graphApi, requests } = setup([{ status: 200, body: { recipient_id: PSID } }]);

    const result = await graphApi.post('/me/messages', { recipient: { id: PSID } });

    expect(result).toEqual({ recipient_id: PSID });
    const [request] = requests;
    expect(request.method).toBe('POST');
    expect(`${request.url.origin}${request.url.pathname}`).toBe(
      'https://graph.facebook.com/v27.0/me/messages',
    );
    expect(request.url.searchParams.get('appsecret_proof')).toBe(APP_SECRET_PROOF);
    expect(request.url.searchParams.has('access_token')).toBe(false);
    expect(request.url.href).not.toContain(ACCESS_TOKEN);
    expect(request.headers).toEqual({
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    });
    expect(request.body).toEqual({ recipient: { id: PSID } });
    expect(request.signal).toBeInstanceOf(AbortSignal);
  });

  it('agrega los parámetros de consulta en un GET sin cuerpo', async () => {
    const { graphApi, requests } = setup([{ status: 200, body: { id: '1', name: 'Página' } }]);

    await graphApi.get('/me', { fields: 'id,name' });

    expect(requests[0].method).toBe('GET');
    expect(requests[0].url.searchParams.get('fields')).toBe('id,name');
    expect(requests[0].body).toBeUndefined();
    expect(requests[0].headers).toEqual({ Authorization: `Bearer ${ACCESS_TOKEN}` });
  });

  it('omite appsecret_proof si no hay App Secret', async () => {
    const { graphApi, requests } = setup([], { appSecret: undefined });

    await graphApi.get('/me');

    expect(requests[0].url.searchParams.has('appsecret_proof')).toBe(false);
  });

  it('falla con MESSENGER_NOT_CONFIGURED sin token y no llama a la API', async () => {
    const { graphApi, requests } = setup([], { accessToken: undefined });

    const error = await captureError(graphApi.get('/me'));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'MESSENGER_NOT_CONFIGURED', status: 503 });
    expect(requests).toHaveLength(0);
  });
});

describe('createGraphApiClient: reintentos', () => {
  it.each([
    ['un 500', graphError(500, { code: 2 })],
    ['un 503 sin cuerpo JSON', () => new Response('Service Unavailable', { status: 503 })],
    ['un 429', graphError(429, { code: 4 })],
    ['el límite de la Send API (613)', graphError(400, { code: 613 })],
    ['un error de red', new TypeError('fetch failed')],
    ['un tiempo de espera agotado', new DOMException('Tiempo agotado', 'TimeoutError')],
  ])('reintenta con backoff ante %s', async (_, failure) => {
    const { graphApi, requests, sleep } = setup([failure, failure, { status: 200, body: {} }]);

    await graphApi.post('/me/messages', {});

    expect(requests).toHaveLength(3);
    expect(sleep.mock.calls).toEqual([[500], [1000]]);
  });

  it('lanza el último error al agotar los reintentos', async () => {
    const failure = graphError(500, { code: 1 });
    const { graphApi, requests } = setup([failure, failure, failure, failure]);

    const error = await captureError(graphApi.post('/me/messages', {}));

    expect(requests).toHaveLength(3);
    expect(error.code).toBe('MESSENGER_UNAVAILABLE');
  });

  it.each([
    ['un token inválido', graphError(400, { code: 190 })],
    ['un parámetro inválido', graphError(400, { code: 100 })],
    ['un usuario no disponible', graphError(400, { code: 551 })],
  ])('no reintenta ante %s', async (_, failure) => {
    const { graphApi, requests, sleep } = setup([failure, { status: 200, body: {} }]);

    await expect(graphApi.post('/me/messages', {})).rejects.toBeInstanceOf(ExternalServiceError);
    expect(requests).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('corta la solicitud al superar timeoutMs', async () => {
    const hanging = (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      });
    const { graphApi } = setup([hanging], { timeoutMs: 20, maxRetries: 0 });

    const error = await captureError(graphApi.get('/me'));

    expect(error.code).toBe('MESSENGER_TIMEOUT');
  });
});

describe('createGraphApiClient: traducción de errores', () => {
  it.each([
    [graphError(400, { code: 190, error_subcode: 463 }), 'MESSENGER_AUTH_FAILED'],
    [graphError(400, { code: 551 }), 'MESSENGER_USER_UNAVAILABLE'],
    [graphError(400, { code: 1545041 }), 'MESSENGER_USER_UNAVAILABLE'],
    [graphError(400, { code: 10, error_subcode: 2018108 }), 'MESSENGER_USER_UNAVAILABLE'],
    [graphError(400, { code: 100, error_subcode: 2018001 }), 'MESSENGER_USER_UNAVAILABLE'],
    [graphError(400, { code: 10, error_subcode: 2018278 }), 'MESSENGER_OUTSIDE_WINDOW'],
    [graphError(400, { code: 10, error_subcode: 2534022 }), 'MESSENGER_OUTSIDE_WINDOW'],
    [graphError(403, { code: 10 }), 'MESSENGER_PERMISSION_DENIED'],
    [graphError(400, { code: 200 }), 'MESSENGER_PERMISSION_DENIED'],
    [graphError(400, { code: 100 }), 'MESSENGER_REQUEST_REJECTED'],
  ])('traduce %j a %s', async (failure, code) => {
    const { graphApi } = setup([failure]);

    const error = await captureError(graphApi.post('/me/messages', {}));

    expect(error).toBeInstanceOf(ExternalServiceError);
    expect(error.code).toBe(code);
    expect(error.status).toBe(502);
  });

  it('conserva el código, el subcódigo y el fbtrace_id en los detalles', async () => {
    const { graphApi } = setup([
      graphError(400, { code: 10, error_subcode: 2018278, message: 'Fuera de la ventana' }),
    ]);

    const error = await captureError(graphApi.post('/me/messages', {}));

    expect(error.details).toEqual({
      provider: 'meta',
      status: 400,
      code: 10,
      subcode: 2018278,
      fbtraceId: 'trace-123',
      graphMessage: 'Fuera de la ventana',
    });
  });

  it('falla con MESSENGER_INVALID_RESPONSE si una respuesta correcta no es JSON', async () => {
    const { graphApi } = setup([() => new Response('<html>', { status: 200 })]);

    const error = await captureError(graphApi.get('/me'));

    expect(error.code).toBe('MESSENGER_INVALID_RESPONSE');
  });
});

describe('createGraphApiClient: logs', () => {
  it('no registra el token ni el texto del mensaje, aunque falle y reintente', async () => {
    const lines = [];
    const logger = createLogger(
      { logLevel: 'debug', isDevelopment: false },
      { write: (line) => lines.push(line) },
    );
    const failure = graphError(500, { code: 2 });
    const { graphApi } = setup([new TypeError('fetch failed'), failure, failure], { logger });
    const sendApi = createMessengerSendApi({ graphApi });

    const error = await captureError(sendApi.sendText(PSID, 'Mi celular es 987654321'));
    logger.error({ err: error }, error.message);

    const output = lines.join('');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(output).toContain('Reintentando la solicitud a la Graph API');
    expect(output).not.toContain(ACCESS_TOKEN);
    expect(output).not.toContain(APP_SECRET);
    expect(output).not.toContain('987654321');
  });
});

describe('createMessengerSendApi', () => {
  it('envía texto a /me/messages con messaging_type RESPONSE', async () => {
    const { graphApi, requests } = setup([]);

    await createMessengerSendApi({ graphApi }).sendText(PSID, 'Hola');

    expect(requests[0].url.pathname).toBe('/v27.0/me/messages');
    expect(requests[0].body).toEqual({
      recipient: { id: PSID },
      messaging_type: 'RESPONSE',
      message: { text: 'Hola' },
    });
  });

  it('envía las acciones del remitente sin mensaje', async () => {
    const { graphApi, requests } = setup([]);

    await createMessengerSendApi({ graphApi }).sendAction(PSID, 'typing_on');

    expect(requests[0].body).toEqual({ recipient: { id: PSID }, sender_action: 'typing_on' });
  });
});

describe('createMessengerPageApi', () => {
  it('consulta las suscripciones y el perfil de Messenger de la página del token', async () => {
    const { graphApi, requests } = setup([
      { status: 200, body: { data: [{ id: '9', name: 'App', subscribed_fields: ['messages'] }] } },
      { status: 200, body: { data: [{ get_started: { payload: 'GET_STARTED' } }] } },
      { status: 200, body: { result: 'success' } },
    ]);
    const pageApi = createMessengerPageApi({ graphApi });

    const apps = await pageApi.listSubscribedApps();
    const profile = await pageApi.getMessengerProfile(['get_started', 'greeting']);
    await pageApi.setMessengerProfile({ get_started: { payload: 'GET_STARTED' } });

    expect(apps).toEqual([{ id: '9', name: 'App', subscribed_fields: ['messages'] }]);
    expect(profile).toEqual({ get_started: { payload: 'GET_STARTED' } });
    expect(requests.map(({ method, url }) => `${method} ${url.pathname}`)).toEqual([
      'GET /v27.0/me/subscribed_apps',
      'GET /v27.0/me/messenger_profile',
      'POST /v27.0/me/messenger_profile',
    ]);
    expect(requests[1].url.searchParams.get('fields')).toBe('get_started,greeting');
    expect(requests[2].body).toEqual({ get_started: { payload: 'GET_STARTED' } });
  });
});

describe('createTokenInspector', () => {
  it('describe el token con debug_token', async () => {
    const { graphApi, requests } = setup([
      {
        status: 200,
        body: {
          data: {
            type: 'PAGE',
            is_valid: true,
            profile_id: '123',
            scopes: ['pages_messaging', 'public_profile'],
          },
        },
      },
    ]);

    const token = await createTokenInspector({ graphApi })('token-de-pagina');

    expect(token).toEqual({
      type: 'PAGE',
      isValid: true,
      pageId: '123',
      scopes: ['pages_messaging', 'public_profile'],
    });
    expect(requests[0].url.pathname).toBe('/v27.0/debug_token');
    expect(requests[0].url.searchParams.get('input_token')).toBe('token-de-pagina');
  });

  it('marca como inválido un token sin datos', async () => {
    const { graphApi } = setup([{ status: 200, body: {} }]);

    expect(await createTokenInspector({ graphApi })('x')).toEqual({
      type: null,
      isValid: false,
      pageId: null,
      scopes: [],
    });
  });
});
