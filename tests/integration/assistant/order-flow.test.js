import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHandleIncomingMessage } from '../../../src/modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from '../../../src/modules/assistant/application/run-agent.js';
import { FIRST_CONTACT_GREETING } from '../../../src/modules/assistant/domain/replies.js';
import { createAssistantToolRegistry } from '../../../src/modules/assistant/tools/index.js';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from '../../../src/modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createMysqlPendingQuestionRepository } from '../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';
import { createKeyedQueue } from '../../../src/shared/concurrency/keyed-queue.js';
import { withTransaction } from '../../../src/shared/db/transaction.js';
import { createFakeLogger } from '../../unit/helpers/fake-logger.js';
import {
  createScriptedLanguageModel,
  textResponse,
  toolCall,
  toolCallsResponse,
} from '../../unit/helpers/scripted-language-model.js';
import { createTestPool, uniqueExternalId } from '../helpers/database.js';
import {
  buildOrderUseCases,
  deleteTestProducts,
  insertTestProduct,
  productStock,
} from '../helpers/orders.js';

const pool = createTestPool();
const testProductIds = [];
let cementId;
let brushId;

const PERSONAL_DATA = /Ana Torres|987654321|987 654 321|Los Olivos/;

function buildHandler(script) {
  const model = createScriptedLanguageModel(script);
  const logger = createFakeLogger();
  const orders = buildOrderUseCases(pool);
  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts: async () => [],
    checkAvailability: orders.checkAvailability,
    createOrder: orders.createOrder,
    pendingQuestionRepository: createMysqlPendingQuestionRepository(pool),
  });
  const handle = createHandleIncomingMessage({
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
  return { model, logger, orderLogger: orders.logger, handle };
}

// Respuesta final construida con el resultado de create_order que recibió el modelo.
function replyWithOrderCode(request) {
  const [toolResult] = request.steps.at(-1).toolResults;
  const { orderCode, total } = JSON.parse(toolResult.output);
  return textResponse(`Tu pedido ${orderCode} quedó registrado. Total: ${total}.`);
}

beforeAll(async () => {
  cementId = await insertTestProduct(pool, {
    name: 'Cemento de prueba',
    price: '28.50',
    stock: 10,
  });
  brushId = await insertTestProduct(pool, { name: 'Brocha de prueba', price: '8.50', stock: 5 });
  testProductIds.push(cementId, brushId);
});

afterAll(async () => {
  await deleteTestProducts(pool, testProductIds);
  await pool.end();
});

describe('HandleIncomingMessage: flujo de pedido con MySQL', () => {
  it('verifica disponibilidad, registra el pedido confirmado y propone los datos en el siguiente turno', async () => {
    const externalUserId = uniqueExternalId('psid');
    const items = [
      { product_id: cementId, quantity: 2 },
      { product_id: brushId, quantity: 1 },
    ];
    const { handle, model, logger, orderLogger } = buildHandler([
      toolCallsResponse([toolCall('check_availability', { items }, 'call_check')]),
      textResponse('Resumen: cemento y brocha, total S/ 65.50. ¿Tu nombre, celular y dirección?'),
      toolCallsResponse([
        toolCall(
          'create_order',
          {
            customer_name: 'Ana Torres',
            phone: '+51 987 654 321',
            address: 'Av. Los Olivos 123, San Martín de Porres',
            items,
            customer_confirmed: true,
          },
          'call_order',
        ),
      ]),
      replyWithOrderCode,
      textResponse('¿Usamos los mismos datos de entrega?'),
    ]);
    const message = (text) => ({
      channel: 'messenger',
      externalUserId,
      text,
      externalMessageId: uniqueExternalId('mid'),
    });

    const first = await handle(message('Quiero 2 bolsas de cemento y una brocha'));
    const second = await handle(
      message('Sí, confirmo. Ana Torres, 987 654 321, Av. Los Olivos 123, San Martín de Porres'),
    );
    const third = await handle(message('Quiero hacer otro pedido'));

    expect(first.replies).toEqual([
      FIRST_CONTACT_GREETING,
      'Resumen: cemento y brocha, total S/ 65.50. ¿Tu nombre, celular y dirección?',
    ]);
    const checkResult = JSON.parse(model.requests[1].steps[0].toolResults[0].output);
    expect(checkResult).toMatchObject({ allAvailable: true, total: 'S/ 65.50' });

    const [order] = await buildOrderUseCases(pool).orderRepository.findByConversation(
      second.conversationId,
    );
    expect(second.replies).toEqual([`Tu pedido ${order.code} quedó registrado. Total: S/ 65.50.`]);
    expect(order).toMatchObject({
      customerName: 'Ana Torres',
      phone: '987654321',
      totalCents: 6550,
      items: [
        expect.objectContaining({ productId: cementId, quantity: 2, subtotalCents: 5700 }),
        expect.objectContaining({ productId: brushId, quantity: 1, subtotalCents: 850 }),
      ],
    });
    expect(await productStock(pool, cementId)).toBe(8);
    expect(await productStock(pool, brushId)).toBe(4);

    // Las filas de herramientas guardan los argumentos completos.
    const [toolRows] = await pool.query(
      `SELECT tool_name, payload FROM messages
       WHERE conversation_id = ? AND role = 'tool' ORDER BY id`,
      [second.conversationId],
    );
    expect(toolRows.map((row) => row.tool_name)).toEqual(['check_availability', 'create_order']);
    expect(toolRows[1].payload.arguments).toMatchObject({
      customer_name: 'Ana Torres',
      phone: '987654321',
      customer_confirmed: true,
    });
    expect(toolRows[1].payload.result).toMatchObject({ orderCode: order.code, registered: true });

    // El siguiente turno recibe el perfil guardado en el contexto de la sesión.
    expect(third.replies).toEqual(['¿Usamos los mismos datos de entrega?']);
    const sessionContext = model.requests[4].messages.at(-2).content;
    expect(sessionContext).toContain(
      'nombre "Ana Torres", celular "987654321", dirección "Av. Los Olivos 123, San Martín de Porres"',
    );

    // Ningún log lleva nombre, celular ni dirección.
    const logged = JSON.stringify(
      [logger, orderLogger].flatMap((log) => Object.values(log).flatMap((fn) => fn.mock.calls)),
    );
    expect(logged).toContain(order.code);
    expect(logged).not.toMatch(PERSONAL_DATA);
  });

  it('sin confirmación explícita no registra el pedido ni descuenta stock', async () => {
    const before = await productStock(pool, cementId);
    const { handle, model } = buildHandler([
      toolCallsResponse([
        toolCall('create_order', {
          customer_name: 'Ana Torres',
          phone: '987654321',
          address: 'Av. Los Olivos 123, San Martín de Porres',
          items: [{ product_id: cementId, quantity: 1 }],
          customer_confirmed: false,
        }),
      ]),
      textResponse('Antes de registrarlo, ¿confirmas el pedido?'),
    ]);

    const result = await handle({
      channel: 'messenger',
      externalUserId: uniqueExternalId('psid'),
      text: 'Ana Torres, 987654321, Av. Los Olivos 123, San Martín de Porres',
      externalMessageId: uniqueExternalId('mid'),
    });

    const toolOutput = JSON.parse(model.requests[1].steps[0].toolResults[0].output);
    expect(toolOutput.error.code).toBe('CUSTOMER_CONFIRMATION_REQUIRED');
    expect(result.replies.at(-1)).toBe('Antes de registrarlo, ¿confirmas el pedido?');
    expect(await productStock(pool, cementId)).toBe(before);
    expect(
      await buildOrderUseCases(pool).orderRepository.findByConversation(result.conversationId),
    ).toEqual([]);
  });
});
