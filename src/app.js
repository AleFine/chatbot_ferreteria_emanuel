import express, { Router } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { createProductsRouter } from './modules/catalog/http/products.routes.js';
import { createChatRouter } from './modules/channels/api/chat.routes.js';
import { createMessengerWebhookRouter } from './modules/channels/messenger/http/messenger-webhook.routes.js';
import { createConversationsRouter } from './modules/conversations/http/conversations.routes.js';
import { createOrdersRouter } from './modules/orders/http/orders.routes.js';
import { createPendingQuestionsRouter } from './modules/support/http/pending-questions.routes.js';
import { requireApiKey } from './shared/http/middlewares/api-key.js';
import { createErrorHandler } from './shared/http/middlewares/error-handler.js';
import { notFound } from './shared/http/middlewares/not-found.js';
import { createRateLimiter } from './shared/http/middlewares/rate-limit.js';
import { requestId } from './shared/http/middlewares/request-id.js';
import { createHealthRouter } from './shared/http/routes/health.routes.js';

function resolveLogLevel(req, res, err) {
  if (err || res.statusCode >= 500) return 'error';
  if (res.statusCode >= 400) return 'warn';
  return 'info';
}

// Registra solo los datos útiles de la petición; omite cabeceras, query string y cuerpo.
const httpSerializers = {
  req: (req) => ({
    id: req.id,
    method: req.method,
    path: req.url.split('?')[0],
    remoteAddress: req.remoteAddress,
  }),
  res: (res) => ({ statusCode: res.statusCode }),
};

/**
 * API REST protegida con X-API-Key. El límite general cuenta también las solicitudes sin clave
 * y el JSON se interpreta solo después de autenticar.
 * api: { handleIncomingMessage, products, orders, conversations, messages, pendingQuestions }.
 */
function createApiRouter({ settings, logger, api }) {
  const { windowMs, max, chatMax } = settings.rateLimit;
  const router = Router();

  router.use(createRateLimiter({ windowMs, limit: max, logger }));
  router.use(requireApiKey(settings.key));
  router.use(express.json({ limit: settings.bodyLimitBytes }));

  router.use(
    '/chat',
    createChatRouter({
      handleIncomingMessage: api.handleIncomingMessage,
      rateLimiter: createRateLimiter({ windowMs, limit: chatMax, logger }),
    }),
  );
  router.use(
    '/conversations',
    createConversationsRouter({ conversations: api.conversations, messages: api.messages }),
  );
  router.use('/products', createProductsRouter({ products: api.products }));
  router.use('/orders', createOrdersRouter({ orders: api.orders }));
  router.use(
    '/pending-questions',
    createPendingQuestionsRouter({ pendingQuestions: api.pendingQuestions }),
  );

  return router;
}

/**
 * messenger: { processEvent, dispatcher } atiende en segundo plano los eventos del webhook.
 */
export function createApp({
  config,
  logger,
  healthChecks = [],
  healthCheckTimeoutMs,
  api,
  messenger = {},
}) {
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

  app.use('/health', createHealthRouter({ checks: healthChecks, timeoutMs: healthCheckTimeoutMs }));
  app.use('/api/v1', createApiRouter({ settings: config.api, logger, api }));
  app.use(
    '/webhooks/messenger',
    createMessengerWebhookRouter({ settings: config.messenger, ...messenger }),
  );

  app.use(notFound);
  app.use(createErrorHandler({ logger, exposeStack: config.exposeErrorStack }));

  return app;
}
