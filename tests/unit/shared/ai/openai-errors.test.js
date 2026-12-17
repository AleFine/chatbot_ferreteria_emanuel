import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  NotFoundError,
  OpenAIError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from 'openai';
import { describe, expect, it } from 'vitest';
import { translateOpenAIError } from '../../../../src/shared/ai/openai-errors.js';
import { ExternalServiceError } from '../../../../src/shared/errors/index.js';

const LEAKED_KEY_FRAGMENT = 'sk-proj-abcd';

function apiError(ErrorClass, status, message = 'error de OpenAI') {
  return new ErrorClass(
    status,
    { message, type: 'invalid_request_error' },
    message,
    new Headers({ 'x-request-id': 'req_123' }),
  );
}

describe('translateOpenAIError', () => {
  it.each([
    ['timeout', () => new APIConnectionTimeoutError(), 'OPENAI_TIMEOUT'],
    [
      'conexión',
      () => new APIConnectionError({ cause: new Error('ECONNRESET') }),
      'OPENAI_UNREACHABLE',
    ],
    ['401', () => apiError(AuthenticationError, 401), 'OPENAI_AUTH_FAILED'],
    ['403', () => apiError(PermissionDeniedError, 403), 'OPENAI_AUTH_FAILED'],
    ['429', () => apiError(RateLimitError, 429), 'OPENAI_RATE_LIMITED'],
    ['400', () => apiError(BadRequestError, 400), 'OPENAI_REQUEST_REJECTED'],
    ['404', () => apiError(NotFoundError, 404), 'OPENAI_REQUEST_REJECTED'],
    ['422', () => apiError(UnprocessableEntityError, 422), 'OPENAI_REQUEST_REJECTED'],
    ['500', () => apiError(InternalServerError, 500), 'OPENAI_UNAVAILABLE'],
    ['cancelación', () => new APIUserAbortError(), 'OPENAI_ERROR'],
    ['error genérico del SDK', () => new OpenAIError('fallo'), 'OPENAI_ERROR'],
  ])('traduce el error de %s a ExternalServiceError con código %s', (_, createError, code) => {
    const translated = translateOpenAIError(createError());

    expect(translated).toBeInstanceOf(ExternalServiceError);
    expect(translated.status).toBe(502);
    expect(translated.code).toBe(code);
    expect(translated.details.provider).toBe('openai');
  });

  it('incluye el estado HTTP y el id de solicitud de OpenAI en los detalles', () => {
    const translated = translateOpenAIError(apiError(RateLimitError, 429));

    expect(translated.details).toEqual({ provider: 'openai', status: 429, requestId: 'req_123' });
  });

  it('conserva la causa de los errores que no son de autenticación', () => {
    const original = apiError(InternalServerError, 503);

    expect(translateOpenAIError(original).cause).toBe(original);
  });

  it.each([
    [AuthenticationError, 401],
    [PermissionDeniedError, 403],
  ])(
    'no conserva el mensaje de OpenAI ante %o porque incluye parte de la clave',
    (ErrorClass, status) => {
      const original = apiError(
        ErrorClass,
        status,
        `Incorrect API key provided: ${LEAKED_KEY_FRAGMENT}****wxyz`,
      );

      const translated = translateOpenAIError(original);

      expect(translated.cause).toBeUndefined();
      expect(translated.message).not.toContain(LEAKED_KEY_FRAGMENT);
      expect(JSON.stringify(translated.details)).not.toContain(LEAKED_KEY_FRAGMENT);
    },
  );

  it('devuelve intactos los errores que no provienen del SDK', () => {
    const original = new TypeError('otro fallo');

    expect(translateOpenAIError(original)).toBe(original);
  });
});
