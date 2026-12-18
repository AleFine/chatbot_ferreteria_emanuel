import { createHmac } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { AppError, ExternalServiceError } from '../../../../shared/errors/index.js';

export const GRAPH_API_BASE_URL = 'https://graph.facebook.com';

const RETRY_BASE_DELAY_MS = 500;
const GRAPH_MESSAGE_MAX_LENGTH = 300;

// Límites de tasa de la aplicación, del usuario, de la página y de la Send API.
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);
// Persona que bloqueó la página, desactivó su cuenta o no puede recibir mensajes.
const USER_UNAVAILABLE = [[551], [1545041], [10, 2018108], [100, 2018001]];
// Mensaje fuera de la ventana de 24 horas.
const OUTSIDE_WINDOW_SUBCODES = new Set([2018278, 2534022, 2018065]);

const matches = (graphError, [code, subcode]) =>
  graphError.code === code && (subcode === undefined || graphError.error_subcode === subcode);

// Clasifica el error de Graph como [code, mensaje, reintentable]; se aplica la primera coincidencia.
function classify(status, graphError) {
  if (USER_UNAVAILABLE.some((rule) => matches(graphError, rule))) {
    return ['MESSENGER_USER_UNAVAILABLE', 'La persona no está disponible en Messenger', false];
  }
  if (graphError.code === 10 && OUTSIDE_WINDOW_SUBCODES.has(graphError.error_subcode)) {
    return [
      'MESSENGER_OUTSIDE_WINDOW',
      'El mensaje está fuera de la ventana de 24 horas de Messenger',
      false,
    ];
  }
  if (RATE_LIMIT_CODES.has(graphError.code) || status === 429) {
    return ['MESSENGER_RATE_LIMITED', 'La Graph API limitó las solicitudes', true];
  }
  if (graphError.code === 190 || status === 401) {
    return [
      'MESSENGER_AUTH_FAILED',
      'La Graph API rechazó META_PAGE_ACCESS_TOKEN: es inválido o venció',
      false,
    ];
  }
  if (graphError.code === 10 || graphError.code === 200 || status === 403) {
    return ['MESSENGER_PERMISSION_DENIED', 'La app no tiene permisos para esta operación', false];
  }
  if (status >= 500) {
    return ['MESSENGER_UNAVAILABLE', 'La Graph API no está disponible en este momento', true];
  }
  if (status >= 400) {
    return ['MESSENGER_REQUEST_REJECTED', 'La Graph API rechazó la solicitud', false];
  }
  return ['MESSENGER_ERROR', 'La Graph API respondió con un error inesperado', false];
}

function graphApiError(code, message, { retryable = false, details, cause } = {}) {
  const error = new ExternalServiceError(message, {
    code,
    details: { provider: 'meta', ...details },
    ...(cause && { cause }),
  });
  error.retryable = retryable;
  return error;
}

function truncate(text) {
  if (typeof text !== 'string') return undefined;
  return text.length > GRAPH_MESSAGE_MAX_LENGTH
    ? `${text.slice(0, GRAPH_MESSAGE_MAX_LENGTH)}…`
    : text;
}

// Traduce una respuesta de error de Graph conservando su código y su fbtrace_id.
export function translateGraphError(status, body) {
  const graphError = body?.error ?? {};
  const [code, message, retryable] = classify(status, graphError);
  return graphApiError(code, message, {
    retryable,
    details: {
      status,
      code: graphError.code,
      subcode: graphError.error_subcode,
      fbtraceId: graphError.fbtrace_id,
      graphMessage: truncate(graphError.message),
    },
  });
}

function translateFetchError(err) {
  if (err?.name === 'TimeoutError') {
    return graphApiError(
      'MESSENGER_TIMEOUT',
      'La Graph API no respondió dentro del tiempo límite',
      {
        retryable: true,
      },
    );
  }
  return graphApiError('MESSENGER_UNREACHABLE', 'No se pudo conectar con la Graph API', {
    retryable: true,
    cause: err,
  });
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Cliente mínimo de la Graph API: request(method, path, { query, body }) → JSON de la respuesta.
 * Envía el token en la cabecera Authorization, agrega appsecret_proof si hay App Secret y
 * reintenta con backoff exponencial solo ante errores de red, 5xx y límites de tasa.
 * No registra el token, la URL completa ni el cuerpo de las solicitudes.
 */
export function createGraphApiClient({
  accessToken,
  appSecret,
  version,
  timeoutMs,
  maxRetries,
  logger,
  baseUrl = GRAPH_API_BASE_URL,
  fetch = globalThis.fetch,
  sleep = delay,
  retryBaseDelayMs = RETRY_BASE_DELAY_MS,
}) {
  // Prueba de que quien llama conoce el App Secret; Meta la exige si se activa "Require App Secret".
  const appSecretProof =
    accessToken && appSecret
      ? createHmac('sha256', appSecret).update(accessToken).digest('hex')
      : null;

  function assertConfigured() {
    if (!accessToken) {
      throw new AppError('Falta META_PAGE_ACCESS_TOKEN: defínela para usar la Graph API', {
        code: 'MESSENGER_NOT_CONFIGURED',
        status: 503,
      });
    }
  }

  function buildUrl(path, query = {}) {
    const url = new URL(`${baseUrl}/${version}${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    if (appSecretProof) url.searchParams.set('appsecret_proof', appSecretProof);
    return url;
  }

  async function attempt(method, url, body) {
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw translateFetchError(err);
    }

    const payload = await readJson(response);
    if (!response.ok) throw translateGraphError(response.status, payload);
    if (payload === null) {
      throw graphApiError(
        'MESSENGER_INVALID_RESPONSE',
        'La Graph API devolvió una respuesta ilegible',
        {
          details: { status: response.status },
        },
      );
    }
    return payload;
  }

  async function request(method, path, { query, body } = {}) {
    assertConfigured();
    const url = buildUrl(path, query);

    for (let attemptNumber = 1; ; attemptNumber += 1) {
      try {
        return await attempt(method, url, body);
      } catch (err) {
        if (!err.retryable || attemptNumber > maxRetries) throw err;
        const waitMs = retryBaseDelayMs * 2 ** (attemptNumber - 1);
        logger?.warn(
          { code: err.code, status: err.details?.status, attempt: attemptNumber, path, waitMs },
          'Reintentando la solicitud a la Graph API',
        );
        await sleep(waitMs);
      }
    }
  }

  return {
    get: (path, query) => request('GET', path, { query }),
    post: (path, body, query) => request('POST', path, { body, query }),
  };
}
