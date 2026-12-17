import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ConflictError, ExternalServiceError } from '../../src/shared/errors/index.js';
import { createErrorHandler } from '../../src/shared/http/middlewares/error-handler.js';
import { requestId } from '../../src/shared/http/middlewares/request-id.js';

const logger = pino({ level: 'silent' });

// App mínima con rutas de prueba que lanzan distintos tipos de error.
function buildTestApp({ exposeStack = false } = {}) {
  const app = express();
  app.use(requestId());
  app.use(express.json());

  app.get('/conflict', () => {
    throw new ConflictError('Stock insuficiente', { details: { sku: 'MRT-001' } });
  });
  app.get('/external', async () => {
    throw new ExternalServiceError();
  });
  app.post('/validate', (req) => {
    z.object({ quantity: z.number().int().positive() }).parse(req.body);
  });
  app.get('/unexpected', async () => {
    throw new Error('detalle interno sensible');
  });

  app.use(createErrorHandler({ logger, exposeStack }));
  return app;
}

describe('createErrorHandler', () => {
  it('usa el estado y código de un AppError', async () => {
    const response = await request(buildTestApp()).get('/conflict');

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Stock insuficiente',
        requestId: response.headers['x-request-id'],
        details: { sku: 'MRT-001' },
      },
    });
  });

  it('propaga errores de servicios externos lanzados en handlers async', async () => {
    const response = await request(buildTestApp()).get('/external');

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('EXTERNAL_SERVICE_ERROR');
  });

  it('convierte un error de zod en 400 VALIDATION_ERROR con los issues', async () => {
    const response = await request(buildTestApp()).post('/validate').send({ quantity: -1 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual([
      { path: 'quantity', code: 'too_small', message: expect.any(String) },
    ]);
  });

  it('oculta los detalles de errores inesperados', async () => {
    const response = await request(buildTestApp()).get('/unexpected');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(response.body.error.message).not.toMatch(/sensible/);
    expect(response.body.error.stack).toBeUndefined();
  });

  it('incluye el stack solo cuando exposeStack está activo', async () => {
    const response = await request(buildTestApp({ exposeStack: true })).get('/unexpected');

    expect(response.status).toBe(500);
    expect(response.body.error.stack).toMatch(/detalle interno sensible/);
  });

  it('responde 415 INVALID_REQUEST ante un charset no soportado', async () => {
    const response = await request(buildTestApp())
      .post('/validate')
      .set('Content-Type', 'application/json; charset=iso-8859-1')
      .send('{"quantity": 1}');

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });
});
