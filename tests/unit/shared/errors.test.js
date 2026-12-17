import { describe, expect, it } from 'vitest';
import {
  AppError,
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '../../../src/shared/errors/index.js';

describe('AppError', () => {
  it('usa valores por defecto de error interno', () => {
    const error = new AppError('Fallo');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AppError');
    expect(error.message).toBe('Fallo');
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.status).toBe(500);
    expect(error.details).toBeUndefined();
  });

  it('conserva código, estado, detalles y causa', () => {
    const cause = new Error('origen');
    const error = new AppError('Fallo', {
      code: 'CUSTOM',
      status: 418,
      details: { field: 'x' },
      cause,
    });

    expect(error.code).toBe('CUSTOM');
    expect(error.status).toBe(418);
    expect(error.details).toEqual({ field: 'x' });
    expect(error.cause).toBe(cause);
  });
});

describe('subclases de AppError', () => {
  it.each([
    [ValidationError, 400, 'VALIDATION_ERROR'],
    [UnauthorizedError, 401, 'UNAUTHORIZED'],
    [NotFoundError, 404, 'NOT_FOUND'],
    [ConflictError, 409, 'CONFLICT'],
    [ExternalServiceError, 502, 'EXTERNAL_SERVICE_ERROR'],
    [TooManyRequestsError, 429, 'RATE_LIMITED'],
    [ServiceUnavailableError, 503, 'SERVICE_UNAVAILABLE'],
  ])('%o tiene estado %i y código %s', (ErrorClass, status, code) => {
    const error = new ErrorClass();

    expect(error).toBeInstanceOf(AppError);
    expect(error.name).toBe(ErrorClass.name);
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
    expect(error.message).toEqual(expect.any(String));
  });

  it('permite personalizar mensaje, código y detalles pero no el estado', () => {
    const error = new ConflictError('Stock insuficiente', {
      code: 'INSUFFICIENT_STOCK',
      status: 500,
      details: { sku: 'MRT-001' },
    });

    expect(error.message).toBe('Stock insuficiente');
    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(error.status).toBe(409);
    expect(error.details).toEqual({ sku: 'MRT-001' });
  });
});
