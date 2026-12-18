import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createHandleIncomingMessage } from '../../../src/modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from '../../../src/modules/assistant/application/run-agent.js';
import { FIRST_CONTACT_GREETING } from '../../../src/modules/assistant/domain/replies.js';
import { createAssistantToolRegistry } from '../../../src/modules/assistant/tools/index.js';
import { createProcessMessengerEvent } from '../../../src/modules/channels/messenger/application/process-messenger-event.js';
import { createGraphApiClient } from '../../../src/modules/channels/messenger/infrastructure/graph-api-client.js';
import { createMessengerSendApi } from '../../../src/modules/channels/messenger/infrastructure/messenger-send-api.js';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from '../../../src/modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createMysqlPendingQuestionRepository } from '../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';
import { createInProcessDispatcher } from '../../../src/shared/concurrency/in-process-dispatcher.js';
import { createKeyedQueue } from '../../../src/shared/concurrency/keyed-queue.js';
import { withTransaction } from '../../../src/shared/db/transaction.js';
import { buildApiApp, createFakeApi } from '../../http/helpers/api-app.js';
import { MESSENGER_ENV, PAGE_ID, postWebhook, textWebhook } from '../../http/helpers/messenger.js';
import { createFakeFetch } from '../../unit/helpers/fake-fetch.js';
import { createFakeLogger } from '../../unit/helpers/fake-logger.js';
import { createScriptedLanguageModel } from '../../unit/helpers/scripted-language-model.js';
import { countRows, createTestPool, uniqueExternalId } from '../helpers/database.js';

const pool = createTestPool();

// Webhook completo sobre MySQL con un modelo guionizado y la Graph API sustituida por un fetch falso.
function buildMessengerApp(script = []) {
  const logger = createFakeLogger();
  const model = createScriptedLanguageModel(script);
  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts: async () => [],
    pendingQuestionRepository: createMysqlPendingQuestionRepository(pool),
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

  const graph = createFakeFetch();
  const graphApi = createGraphApiClient({
    accessToken: MESSENGER_ENV.META_PAGE_ACCESS_TOKEN,
    appSecret: MESSENGER_ENV.META_APP_SECRET,
    version: 'v27.0',
    timeoutMs: 1000,
    maxRetries: 0,
    logger,
    fetch: graph.fetch,
  });
  const dispatcher = createInProcessDispatcher({ logger });
  const processEvent = createProcessMessengerEvent({
    handleIncomingMessage,
    sendApi: createMessengerSendApi({ graphApi }),
    queue: createKeyedQueue(),
    logger,
  });

  const app = buildApiApp({
    env: MESSENGER_ENV,
    api: createFakeApi(),
    messenger: { processEvent, dispatcher },
  });
  return { app, dispatcher, model, sent: graph.requests };
}

// Resume cada llamada a la Send API como la acción enviada o el texto del mensaje.
const summarize = (requests) =>
  requests.map(({ body }) => body.sender_action ?? `texto: ${body.message.text}`);

afterAll(() => pool.end());

describe('Webhook de Messenger con MySQL', () => {
  it('saluda a un usuario nuevo que escribe "hola" sin llamar al modelo', async () => {
    const { app, dispatcher, model, sent } = buildMessengerApp();
    const psid = uniqueExternalId('psid');
    const mid = uniqueExternalId('m');

    const response = await postWebhook(request(app), textWebhook({ psid, mid, text: 'hola' }));
    await dispatcher.drain({ timeoutMs: 5000 });

    expect(response.status).toBe(200);
    expect(summarize(sent)).toEqual([
      'mark_seen',
      'typing_on',
      `texto: ${FIRST_CONTACT_GREETING}`,
      'typing_off',
    ]);
    expect(sent[2].body).toEqual({
      recipient: { id: psid },
      messaging_type: 'RESPONSE',
      message: { text: FIRST_CONTACT_GREETING },
    });
    expect(model.requests).toHaveLength(0);
    expect(await countRows(pool, 'messages', 'external_id = ?', [mid])).toBe(1);
  });

  it('no responde de nuevo cuando Meta reenvía un mid ya atendido', async () => {
    const { app, dispatcher, sent } = buildMessengerApp();
    const message = { psid: uniqueExternalId('psid'), mid: uniqueExternalId('m'), text: 'hola' };

    await postWebhook(request(app), textWebhook(message));
    await dispatcher.drain({ timeoutMs: 5000 });
    const sentBeforeRetry = sent.length;
    const retry = await postWebhook(request(app), textWebhook(message));
    await dispatcher.drain({ timeoutMs: 5000 });

    expect(retry.status).toBe(200);
    expect(summarize(sent.slice(sentBeforeRetry))).toEqual([
      'mark_seen',
      'typing_on',
      'typing_off',
    ]);
    expect(await countRows(pool, 'messages', 'external_id = ?', [message.mid])).toBe(1);
  });

  it('no repite el saludo cuando Meta reenvía el postback Empezar', async () => {
    const { app, dispatcher, sent } = buildMessengerApp();
    const psid = uniqueExternalId('psid');
    const mid = uniqueExternalId('m');
    const getStarted = textWebhook({ psid, mid, text: 'x' });
    getStarted.entry[0].messaging[0] = {
      sender: { id: psid },
      recipient: { id: PAGE_ID },
      timestamp: 1765990000000,
      postback: { mid, title: 'Empezar', payload: 'GET_STARTED' },
    };

    await postWebhook(request(app), getStarted);
    await dispatcher.drain({ timeoutMs: 5000 });
    await postWebhook(request(app), getStarted);
    await dispatcher.drain({ timeoutMs: 5000 });

    expect(summarize(sent).filter((entry) => entry.startsWith('texto:'))).toEqual([
      `texto: ${FIRST_CONTACT_GREETING}`,
    ]);
    expect(await countRows(pool, 'messages', 'external_id = ?', [mid])).toBe(1);
  });
});
