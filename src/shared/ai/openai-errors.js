import {
  APIConnectionError,
  APIConnectionTimeoutError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  OpenAIError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from 'openai';
import { ExternalServiceError } from '../errors/index.js';

const REJECTED = 'OpenAI rechazó la solicitud; revisa el modelo configurado y los datos enviados';

// Se aplica la primera coincidencia: las subclases van antes que sus clases base.
const TRANSLATIONS = [
  [APIConnectionTimeoutError, 'OPENAI_TIMEOUT', 'OpenAI no respondió dentro del tiempo límite'],
  [APIConnectionError, 'OPENAI_UNREACHABLE', 'No se pudo conectar con OpenAI'],
  [AuthenticationError, 'OPENAI_AUTH_FAILED', 'OpenAI rechazó la API key configurada'],
  [PermissionDeniedError, 'OPENAI_AUTH_FAILED', 'La API key de OpenAI no tiene permisos'],
  [RateLimitError, 'OPENAI_RATE_LIMITED', 'OpenAI limitó las solicitudes o la cuota se agotó'],
  [BadRequestError, 'OPENAI_REQUEST_REJECTED', REJECTED],
  [ConflictError, 'OPENAI_REQUEST_REJECTED', REJECTED],
  [NotFoundError, 'OPENAI_REQUEST_REJECTED', REJECTED],
  [UnprocessableEntityError, 'OPENAI_REQUEST_REJECTED', REJECTED],
  [InternalServerError, 'OPENAI_UNAVAILABLE', 'OpenAI no está disponible en este momento'],
  [OpenAIError, 'OPENAI_ERROR', 'OpenAI respondió con un error inesperado'],
];

// Los mensajes de autenticación de OpenAI incluyen parte de la clave; no se conservan como causa.
const WITHOUT_CAUSE = [AuthenticationError, PermissionDeniedError];

// Convierte un error del SDK de OpenAI en un error del proyecto; los demás errores se devuelven intactos.
export function translateOpenAIError(err) {
  if (!(err instanceof OpenAIError)) return err;

  const [, code, message] = TRANSLATIONS.find(([ErrorClass]) => err instanceof ErrorClass);
  const keepCause = !WITHOUT_CAUSE.some((ErrorClass) => err instanceof ErrorClass);

  return new ExternalServiceError(message, {
    code,
    details: { provider: 'openai', status: err.status, requestId: err.requestID },
    ...(keepCause && { cause: err }),
  });
}
