import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHandleIncomingMessage } from '../../../src/modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from '../../../src/modules/assistant/application/run-agent.js';
import { FIRST_CONTACT_GREETING } from '../../../src/modules/assistant/domain/replies.js';
import { createAssistantToolRegistry } from '../../../src/modules/assistant/tools/index.js';
import { createSearchProducts } from '../../../src/modules/catalog/application/search-products.js';
import { createMysqlProductRepository } from '../../../src/modules/catalog/infrastructure/mysql-product-repository.js';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from '../../../src/modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createMysqlPendingQuestionRepository } from '../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';
import { createKeyedQueue } from '../../../src/shared/concurrency/keyed-queue.js';
import { withTransaction } from '../../../src/shared/db/transaction.js';
import { buildApiApp, TEST_API_KEY } from '../../http/helpers/api-app.js';
import { createFakeLogger } from '../../unit/helpers/fake-logger.js';
import {
  createScriptedLanguageModel,
  textResponse,
  toolCall,
  toolCallsResponse,
} from '../../unit/helpers/scripted-language-model.js';
import { countRows, createTestPool, uniqueExternalId } from '../helpers/database.js';
import {
  buildOrderUseCases,
  createCustomerWithConversation,
  deleteTestProducts,
  insertTestProduct,
} from '../helpers/orders.js';
import { createHashedEmbedder } from '../helpers/vector.js';

const pool = createTestPool();
const productRepository = createMysqlProductRepository(pool);
const pendingQuestionRepository = createMysqlPendingQuestionRepository(pool);
const orderUseCases = buildOrderUseCases(pool);
const testProductIds = [];
let brushId;
let inactiveId;

// API completa sobre MySQL; el índice vectorial siempre propone la brocha de prueba.
function buildApp(script = []) {
  const model = createScriptedLanguageModel(script);
  const logger = createFakeLogger();
  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts: createSearchProducts({
      embedder: createHashedEmbedder(),
      productIndex: { search: async () => [{ productId: brushId, name: 'Brocha', score: 0.9 }] },
      productRepository,
      limit: 5,
      minScore: 0.4,
    }),
    checkAvailability: orderUseCases.checkAvailability,
    createOrder: orderUseCases.createOrder,
    pendingQuestionRepository,
  });
  const handleIncomingMessage = createHandleIncomingMessage({
    customers: createMysqlCustomerRepository(pool),
    conversations: createMysqlConversationRepository(pool),
    messages: createMysqlMessageRepository(pool),
    runInTransaction: (work) =>
      withTransaction(pool, (connection) =>
        work({
          messages: createMysqlMessageRepository(connection),
          conversations: createMysqlConversationRepository(connection),
        }),
      ),
    runAgent: createRunAgent({ languageModel: model, toolRegistry, maxToolRounds: 3, logger }),
    toolRegistry,
    queue: createKeyedQueue(),
    contextWindowMessages: 20,
    conversationIdleHours: 24,
    logger,
  });

  const app = buildApiApp({
    api: {
      handleIncomingMessage,
      products: productRepository,
      orders: orderUseCases.orderRepository,
      conversations: createMysqlConversationRepository(pool),
      messages: createMysqlMessageRepository(pool),
      pendingQuestions: pendingQuestionRepository,
    },
  });
  return { app, model };
}

function get(app, path) {
  return request(app).get(path).set('X-API-Key', TEST_API_KEY);
}

function postChat(app, body) {
  return request(app).post('/api/v1/chat/messages').set('X-API-Key', TEST_API_KEY).send(body);
}

beforeAll(async () => {
  brushId = await insertTestProduct(pool, { name: 'Brocha de prueba', price: '8.50', stock: 10 });
  inactiveId = await insertTestProduct(pool, { price: '3.00', stock: 0, isActive: false });
  testProductIds.push(brushId, inactiveId);
});

afterAll(async () => {
  await deleteTestProducts(pool, testProductIds);
  await pool.end();
});

describe('API REST con MySQL', () => {
  it('POST /chat/messages saluda a un usuario nuevo sin llamar al modelo', async () => {
    const { app, model } = buildApp();

    const response = await postChat(app, { userId: uniqueExternalId('api'), text: 'hola' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      conversationId: expect.any(Number),
      replies: [FIRST_CONTACT_GREETING],
      duplicate: false,
    });
    expect(model.requests).toHaveLength(0);
  });

  it('descarta un messageId repetido y lo guarda con el espacio de nombres del canal', async () => {
    const { app } = buildApp();
    const body = { userId: uniqueExternalId('api'), text: 'hola', messageId: uniqueExternalId() };

    const first = await postChat(app, body);
    const retry = await postChat(app, body);

    expect(first.body.duplicate).toBe(false);
    expect(retry.body).toEqual({ conversationId: null, replies: [], duplicate: true });
    expect(await countRows(pool, 'messages', 'external_id = ?', [`api:${body.messageId}`])).toBe(1);
  });

  it('GET /conversations/:id/messages devuelve el historial con y sin herramientas', async () => {
    const { app } = buildApp([
      toolCallsResponse([toolCall('search_products', { query: 'brocha' }, 'call_brocha')]),
      textResponse('La brocha cuesta S/ 8.50.'),
    ]);
    const userId = uniqueExternalId('api');
    const greeting = await postChat(app, { userId, text: 'hola' });
    const answer = await postChat(app, { userId, text: '¿Cuánto cuesta la brocha?' });
    const { conversationId } = greeting.body;

    const history = await get(app, `/api/v1/conversations/${conversationId}/messages`);
    const withTools = await get(
      app,
      `/api/v1/conversations/${conversationId}/messages?includeTools=true`,
    );

    expect(answer.body).toEqual({
      conversationId,
      replies: ['La brocha cuesta S/ 8.50.'],
      duplicate: false,
    });
    expect(history.status).toBe(200);
    expect(history.body.data.map(({ role, content }) => [role, content])).toEqual([
      ['user', 'hola'],
      ['assistant', FIRST_CONTACT_GREETING],
      ['user', '¿Cuánto cuesta la brocha?'],
      ['assistant', 'La brocha cuesta S/ 8.50.'],
    ]);
    expect(history.body.data[0]).toEqual({
      id: expect.any(Number),
      role: 'user',
      content: 'hola',
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });

    expect(withTools.body.data.map(({ role }) => role)).toEqual([
      'user',
      'assistant',
      'user',
      'tool',
      'assistant',
    ]);
    const tool = withTools.body.data[3];
    expect(tool).toEqual({
      id: expect.any(Number),
      role: 'tool',
      toolName: 'search_products',
      payload: expect.objectContaining({ arguments: { query: 'brocha' } }),
      createdAt: expect.any(String),
    });
    expect(tool.payload.result.products[0]).toMatchObject({ id: brushId, price: 'S/ 8.50' });
  });

  it('GET /conversations/:id/messages responde 404 si la conversación no existe', async () => {
    const response = await get(buildApp().app, '/api/v1/conversations/999999999/messages');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('lista y detalla los pedidos registrados con el caso de uso, con stock en vivo en el catálogo', async () => {
    const { app } = buildApp();
    const session = await createCustomerWithConversation(pool);
    const stockOf = async () =>
      (await get(app, '/api/v1/products')).body.data.find((product) => product.id === brushId)
        .stock;
    const stockBefore = await stockOf();

    const codes = [];
    for (const quantity of [1, 2]) {
      const { order } = await orderUseCases.createOrder({
        customerId: session.customer.id,
        conversationId: session.conversation.id,
        customerName: 'Ana Torres',
        phone: '987654321',
        address: 'Av. Los Olivos 123, San Martín de Porres',
        items: [{ productId: brushId, quantity }],
      });
      codes.push(order.code);
    }

    const list = await get(app, `/api/v1/orders?customerId=${session.customer.id}&limit=1`);
    const secondPage = await get(
      app,
      `/api/v1/orders?customerId=${session.customer.id}&status=pending&limit=1&offset=1`,
    );
    const detail = await get(app, `/api/v1/orders/${codes[1].toLowerCase()}`);
    const missing = await get(app, '/api/v1/orders/FE-ZZZZZZ');

    expect(list.status).toBe(200);
    expect(list.body.pagination).toEqual({ limit: 1, offset: 0, total: 2 });
    expect(list.body.data).toEqual([
      expect.objectContaining({
        code: codes[1],
        status: 'pending',
        customerId: session.customer.id,
        totalCents: 1700,
        total: 'S/ 17.00',
        itemCount: 1,
      }),
    ]);
    expect(secondPage.body.data.map((order) => order.code)).toEqual([codes[0]]);

    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      code: codes[1],
      customerName: 'Ana Torres',
      phone: '987654321',
      items: [
        {
          productId: brushId,
          productName: 'Brocha de prueba',
          quantity: 2,
          unitPriceCents: 850,
          unitPrice: 'S/ 8.50',
          subtotalCents: 1700,
          subtotal: 'S/ 17.00',
        },
      ],
    });
    expect(missing.status).toBe(404);

    expect(await stockOf()).toBe(stockBefore - 3);
  });

  it('GET /products incluye precio, stock y los productos inactivos', async () => {
    const response = await get(buildApp().app, '/api/v1/products');

    expect(response.status).toBe(200);
    expect(response.body.data.length).toBeGreaterThanOrEqual(12);
    expect(response.body.data.find((product) => product.id === inactiveId)).toMatchObject({
      priceCents: 300,
      price: 'S/ 3.00',
      stock: 0,
      isActive: false,
    });
  });

  it('GET /pending-questions lista las preguntas por estado con paginación', async () => {
    const { app } = buildApp();
    const session = await createCustomerWithConversation(pool);
    const created = await pendingQuestionRepository.create({
      customerId: session.customer.id,
      conversationId: session.conversation.id,
      question: '¿Venden tubos de PVC de 4"?',
    });

    const { total } = (await get(app, '/api/v1/pending-questions?status=open&limit=1')).body
      .pagination;
    const last = await get(
      app,
      `/api/v1/pending-questions?status=open&limit=1&offset=${total - 1}`,
    );
    const answered = await get(app, '/api/v1/pending-questions?status=answered&limit=100');

    expect(last.status).toBe(200);
    expect(last.body).toEqual({
      data: [
        {
          id: created.id,
          status: 'open',
          question: '¿Venden tubos de PVC de 4"?',
          answer: null,
          customerId: session.customer.id,
          conversationId: session.conversation.id,
          createdAt: expect.any(String),
          answeredAt: null,
        },
      ],
      pagination: { limit: 1, offset: total - 1, total },
    });
    expect(answered.body.data.some((question) => question.id === created.id)).toBe(false);
  });
});
