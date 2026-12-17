import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHandleIncomingMessage } from '../../../src/modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from '../../../src/modules/assistant/application/run-agent.js';
import {
  FIRST_CONTACT_GREETING,
  UNKNOWN_INFORMATION_REPLY,
} from '../../../src/modules/assistant/domain/replies.js';
import { createAssistantToolRegistry } from '../../../src/modules/assistant/tools/index.js';
import { createSearchProducts } from '../../../src/modules/catalog/application/search-products.js';
import { createMysqlProductRepository } from '../../../src/modules/catalog/infrastructure/mysql-product-repository.js';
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
import { countRows, createTestPool, uniqueExternalId } from '../helpers/database.js';
import { createHashedEmbedder } from '../helpers/vector.js';

const DRILL_SKU = 'TAL-PERCUTOR-710W';

const pool = createTestPool();
const productRepository = createMysqlProductRepository(pool);
let drillId;

// El índice vectorial se sustituye por uno que siempre propone el taladro; precio y stock vienen de MySQL.
function buildHandler(script) {
  const model = createScriptedLanguageModel(script);
  const logger = createFakeLogger();
  const searchProducts = createSearchProducts({
    embedder: createHashedEmbedder(),
    productIndex: { search: async () => [{ productId: drillId, name: 'Taladro', score: 0.8 }] },
    productRepository,
    limit: 5,
    minScore: 0.4,
  });
  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts,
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
  return { model, handle };
}

async function conversationMessages(conversationId) {
  const [rows] = await pool.query(
    `SELECT role, content, tool_name, tool_call_id, payload, external_id
     FROM messages WHERE conversation_id = ? ORDER BY created_at, id`,
    [conversationId],
  );
  return rows;
}

beforeAll(async () => {
  const products = await productRepository.findAll();
  drillId = products.find((product) => product.sku === DRILL_SKU).id;
});

afterAll(() => pool.end());

describe('HandleIncomingMessage con MySQL', () => {
  it('atiende la primera consulta de un cliente y persiste el turno completo', async () => {
    const externalUserId = uniqueExternalId('psid');
    const externalMessageId = uniqueExternalId('mid');
    const finalText = `El taladro cuesta S/ 189.00 por unidad. ${UNKNOWN_INFORMATION_REPLY}`;
    const { handle, model } = buildHandler([
      toolCallsResponse([
        toolCall('search_products', { query: 'taladro' }, 'call_products'),
        toolCall('search_knowledge_base', { query: '¿Tienen estacionamiento?' }, 'call_kb'),
      ]),
      toolCallsResponse([
        toolCall(
          'register_pending_question',
          { question: '¿Tienen estacionamiento para clientes?' },
          'call_pending',
        ),
      ]),
      textResponse(finalText),
    ]);

    const result = await handle({
      channel: 'messenger',
      externalUserId,
      text: 'Hola, ¿tienen algo para hacer huecos en la pared? ¿Y estacionamiento?',
      externalMessageId,
      event: 'message',
    });

    expect(result).toMatchObject({
      conversationId: expect.any(Number),
      replies: [FIRST_CONTACT_GREETING, finalText],
      duplicate: false,
    });
    expect(model.requests).toHaveLength(3);

    const rows = await conversationMessages(result.conversationId);
    expect(rows.map(({ role, tool_name: toolName }) => [role, toolName])).toEqual([
      ['user', null],
      ['assistant', null],
      ['tool', 'search_products'],
      ['tool', 'search_knowledge_base'],
      ['tool', 'register_pending_question'],
      ['assistant', null],
    ]);
    expect(rows[0]).toMatchObject({
      content: expect.stringContaining('huecos'),
      external_id: externalMessageId,
    });
    expect(rows[1].content).toBe(FIRST_CONTACT_GREETING);
    expect(rows[2]).toMatchObject({
      tool_call_id: 'call_products',
      payload: {
        arguments: { query: 'taladro' },
        result: {
          found: true,
          products: [
            {
              id: drillId,
              name: 'Taladro Percutor 1/2" 710W (marca Truper)',
              unit: 'unidad',
              price: 'S/ 189.00',
              stock: 3,
              available: true,
            },
          ],
        },
        durationMs: expect.any(Number),
      },
    });
    expect(rows[3].payload.result).toMatchObject({ found: false, results: [] });
    expect(rows[5].content).toBe(finalText);

    const [[pending]] = await pool.query(
      `SELECT pq.question, pq.status, pq.conversation_id, c.external_id
       FROM pending_questions pq JOIN customers c ON c.id = pq.customer_id
       WHERE pq.conversation_id = ?`,
      [result.conversationId],
    );
    expect(pending).toEqual({
      question: '¿Tienen estacionamiento para clientes?',
      status: 'open',
      conversation_id: result.conversationId,
      external_id: externalUserId,
    });
  });

  it('en el siguiente turno resume las herramientas previas y no repite el saludo', async () => {
    const externalUserId = uniqueExternalId('psid');
    const { handle, model } = buildHandler([
      toolCallsResponse([toolCall('search_products', { query: 'taladro' }, 'call_1')]),
      textResponse('Tenemos el taladro a S/ 189.00.'),
      textResponse('Quedan 3 unidades.'),
    ]);
    const message = (text) => ({
      channel: 'messenger',
      externalUserId,
      text,
      externalMessageId: uniqueExternalId('mid'),
    });
    await handle(message('¿Tienen taladros?'));

    const second = await handle(message('¿Cuántos quedan?'));

    expect(second.replies).toEqual(['Quedan 3 unidades.']);
    const notes = model.requests[2].messages.find((m) => m.phase === 'commentary');
    expect(notes.content).toContain(`#${drillId} Taladro Percutor`);
    expect(notes.content).toContain('S/ 189.00 por unidad, stock 3');
  });

  it('descarta un mensaje repetido del canal sin duplicar filas', async () => {
    const input = {
      channel: 'messenger',
      externalUserId: uniqueExternalId('psid'),
      text: 'hola',
      externalMessageId: uniqueExternalId('mid'),
    };
    const { handle } = buildHandler([]);

    const first = await handle(input);
    const retry = await handle(input);

    expect(first.replies).toEqual([FIRST_CONTACT_GREETING]);
    expect(retry).toEqual({ conversationId: null, replies: [], duplicate: true, agent: null });
    expect(await countRows(pool, 'messages', 'conversation_id = ?', [first.conversationId])).toBe(
      2,
    );
  });
});
