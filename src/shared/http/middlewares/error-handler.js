import { z } from 'zod';
import { AppError } from '../../errors/index.js';

const BODY_PARSER_ERRORS = new Map([
  [
    'entity.parse.failed',
    {
      status: 400,
      code: 'INVALID_JSON',
      message: 'El cuerpo de la solicitud no es un JSON válido',
    },
  ],
  [
    'entity.too.large',
    {
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'El cuerpo de la solicitud excede el tamaño permitido',
    },
  ],
]);

const INTERNAL_ERROR = {
  status: 500,
  code: 'INTERNAL_ERROR',
  message: 'Error interno del servidor',
};

// Errores 4xx de http-errors (p. ej. body-parser) cuyo estado es seguro exponer.
function isExposableClientError(err) {
  return (
    err?.expose === true && Number.isInteger(err.status) && err.status >= 400 && err.status < 500
  );
}

function formatZodIssues(issues) {
  return issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    code: issue.code,
    message: issue.message,
  }));
}

// Traduce cualquier error a { status, code, message, details } para la respuesta.
function toHttpError(err) {
  if (err instanceof AppError) {
    return { status: err.status, code: err.code, message: err.message, details: err.details };
  }
  if (err instanceof z.ZodError) {
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Los datos enviados no son válidos',
      details: formatZodIssues(err.issues),
    };
  }
  if (BODY_PARSER_ERRORS.has(err?.type)) {
    return BODY_PARSER_ERRORS.get(err.type);
  }
  if (isExposableClientError(err)) {
    return { status: err.status, code: 'INVALID_REQUEST', message: 'La solicitud no es válida' };
  }
  return INTERNAL_ERROR;
}

export function createErrorHandler({ logger, exposeStack = false }) {
  return (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }

    const { status, code, message, details } = toHttpError(err);
    const log = req.log ?? logger;

    if (status >= 500) {
      log.error({ err, code }, message);
    } else {
      log.warn({ code, status }, message);
    }

    const body = { error: { code, message, requestId: req.id } };
    if (details !== undefined) body.error.details = details;
    if (exposeStack && err instanceof Error) body.error.stack = err.stack;

    res.status(status).json(body);
  };
}
