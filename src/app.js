import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { createErrorHandler } from './shared/http/middlewares/error-handler.js';
import { notFound } from './shared/http/middlewares/not-found.js';
import { requestId } from './shared/http/middlewares/request-id.js';
import { createHealthRouter } from './shared/http/routes/health.routes.js';

function resolveLogLevel(req, res, err) {
  if (err || res.statusCode >= 500) return 'error';
  if (res.statusCode >= 400) return 'warn';
  return 'info';
}

// Registra solo los datos útiles de la petición; omite cabeceras y query string.
const httpSerializers = {
  req: (req) => ({
    id: req.id,
    method: req.method,
    path: req.url.split('?')[0],
    remoteAddress: req.remoteAddress,
  }),
  res: (res) => ({ statusCode: res.statusCode }),
};

export function createApp({ config, logger, healthChecks = [], healthCheckTimeoutMs }) {
  const app = express();

  app.set('trust proxy', config.trustProxy);

  app.use(helmet());
  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customLogLevel: resolveLogLevel,
      serializers: httpSerializers,
      quietReqLogger: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/health', createHealthRouter({ checks: healthChecks, timeoutMs: healthCheckTimeoutMs }));

  app.use(notFound);
  app.use(createErrorHandler({ logger, exposeStack: config.exposeErrorStack }));

  return app;
}
