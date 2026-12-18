import pino from 'pino';
import { vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config/env.js';
import { createLogger } from '../../../src/shared/logger.js';

export const TEST_API_KEY = 'clave-de-prueba-0123456789abcdef0123456789';

const BASE_ENV = {
  NODE_ENV: 'test',
  DB_NAME: 'ferreteria',
  DB_USER: 'ferreteria_app',
  DB_PASSWORD: 'test-password',
  QDRANT_URL: 'http://127.0.0.1:6333',
  QDRANT_API_KEY: 'test-api-key',
  API_KEY: TEST_API_KEY,
};

const byPage = (rows, { limit, offset }) => rows.slice(offset, offset + limit);

// Dependencias de la API en memoria con el contrato de los repositorios de MySQL.
export function createFakeApi({
  products = [],
  orders = [],
  conversations = [],
  messages = [],
  pendingQuestions = [],
  chatResult = { conversationId: 1, replies: ['Hola'], duplicate: false, agent: null },
} = {}) {
  return {
    handleIncomingMessage: vi.fn(async () => chatResult),
    products: {
      findAll: vi.fn(async ({ onlyActive = true } = {}) =>
        products.filter((product) => !onlyActive || product.isActive),
      ),
    },
    orders: {
      list: vi.fn(async ({ status, customerId, limit, offset }) => {
        const matching = orders.filter(
          (order) =>
            (status === undefined || order.status === status) &&
            (customerId === undefined || order.customerId === customerId),
        );
        return { orders: byPage(matching, { limit, offset }), total: matching.length };
      }),
      findByCode: vi.fn(async (code) => orders.find((order) => order.code === code) ?? null),
    },
    conversations: {
      findById: vi.fn(
        async (id) => conversations.find((conversation) => conversation.id === id) ?? null,
      ),
    },
    messages: {
      findByConversationId: vi.fn(async (conversationId, { includeTools = false } = {}) =>
        messages.filter(
          (message) =>
            message.conversationId === conversationId && (includeTools || message.role !== 'tool'),
        ),
      ),
    },
    pendingQuestions: {
      list: vi.fn(async ({ status, limit, offset }) => {
        const matching = pendingQuestions.filter(
          (question) => status === undefined || question.status === status,
        );
        return { pendingQuestions: byPage(matching, { limit, offset }), total: matching.length };
      }),
    },
  };
}

// Captura las líneas de log en memoria con la configuración real del logger.
export function createLogCapture() {
  const lines = [];
  const logger = createLogger(
    { logLevel: 'info', isDevelopment: false },
    { write: (line) => lines.push(line) },
  );
  return { logger, lines };
}

export function buildApiApp({
  env = {},
  api = createFakeApi(),
  messenger,
  logger = pino({ level: 'silent' }),
  healthChecks = [],
  healthCheckTimeoutMs,
} = {}) {
  const config = loadConfig({ ...BASE_ENV, ...env });
  return createApp({ config, logger, healthChecks, healthCheckTimeoutMs, api, messenger });
}
