import { AppError } from './app-error.js';

export class ValidationError extends AppError {
  constructor(message = 'Los datos enviados no son válidos', options = {}) {
    super(message, { code: 'VALIDATION_ERROR', ...options, status: 400 });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'No autorizado', options = {}) {
    super(message, { code: 'UNAUTHORIZED', ...options, status: 401 });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Acceso denegado', options = {}) {
    super(message, { code: 'FORBIDDEN', ...options, status: 403 });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Recurso no encontrado', options = {}) {
    super(message, { code: 'NOT_FOUND', ...options, status: 404 });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflicto con el estado actual del recurso', options = {}) {
    super(message, { code: 'CONFLICT', ...options, status: 409 });
  }
}

export class ExternalServiceError extends AppError {
  constructor(message = 'Un servicio externo no respondió correctamente', options = {}) {
    super(message, { code: 'EXTERNAL_SERVICE_ERROR', ...options, status: 502 });
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Demasiadas solicitudes, intenta de nuevo más tarde', options = {}) {
    super(message, { code: 'RATE_LIMITED', ...options, status: 429 });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'El servicio no está disponible', options = {}) {
    super(message, { code: 'SERVICE_UNAVAILABLE', ...options, status: 503 });
  }
}
