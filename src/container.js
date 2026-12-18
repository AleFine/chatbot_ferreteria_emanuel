import { createHandleIncomingMessage } from './modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from './modules/assistant/application/run-agent.js';
import { createAssistantToolRegistry } from './modules/assistant/tools/index.js';
import { createProcessMessengerEvent } from './modules/channels/messenger/application/process-messenger-event.js';
import { createGraphApiClient } from './modules/channels/messenger/infrastructure/graph-api-client.js';
import { createMessengerSendApi } from './modules/channels/messenger/infrastructure/messenger-send-api.js';
import { createIndexProducts } from './modules/catalog/application/index-products.js';
import { createListCatalog } from './modules/catalog/application/list-catalog.js';
import { createSearchProducts } from './modules/catalog/application/search-products.js';
import { createMysqlProductRepository } from './modules/catalog/infrastructure/mysql-product-repository.js';
import { createQdrantProductIndex } from './modules/catalog/infrastructure/qdrant-product-index.js';
import { createMysqlConversationRepository } from './modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from './modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from './modules/customers/infrastructure/mysql-customer-repository.js';
import { createIndexFaqs } from './modules/knowledge/application/index-faqs.js';
import { createSearchKnowledgeBase } from './modules/knowledge/application/search-knowledge-base.js';
import { createMysqlFaqRepository } from './modules/knowledge/infrastructure/mysql-faq-repository.js';
import { createQdrantFaqIndex } from './modules/knowledge/infrastructure/qdrant-faq-index.js';
import { createCheckAvailability } from './modules/orders/application/check-availability.js';
import { createCreateOrder } from './modules/orders/application/create-order.js';
import { createMysqlOrderRepository } from './modules/orders/infrastructure/mysql-order-repository.js';
import { createMysqlPendingQuestionRepository } from './modules/support/infrastructure/mysql-pending-question-repository.js';
import { createOpenAIClientProvider } from './shared/ai/openai-client.js';
import { createOpenAIEmbedder } from './shared/ai/openai-embedder.js';
import { createOpenAILanguageModel } from './shared/ai/openai-language-model.js';
import { createInProcessDispatcher } from './shared/concurrency/in-process-dispatcher.js';
import { createKeyedQueue } from './shared/concurrency/keyed-queue.js';
import { createMysqlPool, pingMysql } from './shared/db/mysql.js';
import { withTransaction } from './shared/db/transaction.js';
import { createLogger } from './shared/logger.js';
import { createQdrantClient, pingQdrant } from './shared/vector/qdrant.js';

/**
 * Raíz de composición: crea las dependencias compartidas de la aplicación.
 * options.clock fija la hora con la que se atienden los mensajes y options.onEmbeddingUsage recibe
 * el consumo de cada solicitud de embeddings.
 */
export function buildContainer(config, { clock, onEmbeddingUsage } = {}) {
  const logger = createLogger(config);
  const mysqlPool = createMysqlPool(config.db);
  const qdrantClient = createQdrantClient(config.qdrant);
  const getOpenAIClient = createOpenAIClientProvider(config.openai);
  const embedder = createOpenAIEmbedder({
    getClient: getOpenAIClient,
    ...config.embeddings,
    onUsage: onEmbeddingUsage,
  });
  const languageModel = createOpenAILanguageModel({
    getClient: getOpenAIClient,
    ...config.languageModel,
  });

  const repositories = {
    products: createMysqlProductRepository(mysqlPool),
    faqs: createMysqlFaqRepository(mysqlPool),
    customers: createMysqlCustomerRepository(mysqlPool),
    conversations: createMysqlConversationRepository(mysqlPool),
    messages: createMysqlMessageRepository(mysqlPool),
    pendingQuestions: createMysqlPendingQuestionRepository(mysqlPool),
    orders: createMysqlOrderRepository(mysqlPool),
  };

  // Repositorios de pedidos ligados a una misma transacción.
  function runOrderTransaction(work) {
    return withTransaction(mysqlPool, (connection) =>
      work({
        products: createMysqlProductRepository(connection),
        orders: createMysqlOrderRepository(connection),
        customers: createMysqlCustomerRepository(connection),
      }),
    );
  }

  const vectorIndexOptions = {
    client: qdrantClient,
    dimensions: config.embeddings.dimensions,
    collectionPrefix: config.qdrant.collectionPrefix,
  };
  const vectorIndexes = {
    faqs: createQdrantFaqIndex(vectorIndexOptions),
    products: createQdrantProductIndex(vectorIndexOptions),
  };

  const useCases = {
    searchKnowledgeBase: createSearchKnowledgeBase({
      embedder,
      faqIndex: vectorIndexes.faqs,
      ...config.knowledgeBase.faqs,
    }),
    searchProducts: createSearchProducts({
      embedder,
      productIndex: vectorIndexes.products,
      productRepository: repositories.products,
      ...config.knowledgeBase.products,
    }),
    indexFaqs: createIndexFaqs({
      faqRepository: repositories.faqs,
      faqIndex: vectorIndexes.faqs,
      embedder,
    }),
    indexProducts: createIndexProducts({
      productRepository: repositories.products,
      productIndex: vectorIndexes.products,
      embedder,
    }),
    listCatalog: createListCatalog({ productRepository: repositories.products }),
    checkAvailability: createCheckAvailability({ productRepository: repositories.products }),
    createOrder: createCreateOrder({
      runInTransaction: runOrderTransaction,
      orderRepository: repositories.orders,
      logger,
    }),
  };

  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: useCases.searchKnowledgeBase,
    searchProducts: useCases.searchProducts,
    listCatalog: useCases.listCatalog,
    checkAvailability: useCases.checkAvailability,
    createOrder: useCases.createOrder,
    pendingQuestionRepository: repositories.pendingQuestions,
  });

  // Repositorios ligados a una conexión con una transacción abierta.
  function runInTransaction(work) {
    return withTransaction(mysqlPool, (connection) =>
      work({
        messages: createMysqlMessageRepository(connection),
        conversations: createMysqlConversationRepository(connection),
      }),
    );
  }

  useCases.handleIncomingMessage = createHandleIncomingMessage({
    customers: repositories.customers,
    conversations: repositories.conversations,
    messages: repositories.messages,
    runInTransaction,
    runAgent: createRunAgent({
      languageModel,
      toolRegistry,
      maxToolRounds: config.assistant.maxToolRounds,
      logger,
    }),
    toolRegistry,
    queue: createKeyedQueue(),
    contextWindowMessages: config.assistant.contextWindowMessages,
    conversationIdleHours: config.assistant.conversationIdleHours,
    logger,
    clock,
  });

  // Graph API con el token de la página; falla al usarse si falta META_PAGE_ACCESS_TOKEN.
  const graphApi = createGraphApiClient({
    accessToken: config.messenger.pageAccessToken,
    appSecret: config.messenger.appSecret,
    ...config.messenger.graphApi,
    logger,
  });
  const eventDispatcher = createInProcessDispatcher({ logger });

  useCases.processMessengerEvent = createProcessMessengerEvent({
    handleIncomingMessage: useCases.handleIncomingMessage,
    sendApi: createMessengerSendApi({ graphApi }),
    queue: createKeyedQueue(),
    logger,
  });

  const healthChecks = [
    { name: 'mysql', check: () => pingMysql(mysqlPool) },
    { name: 'qdrant', check: () => pingQdrant(qdrantClient) },
  ];

  let closing;

  // Libera los recursos una sola vez aunque se invoque varias veces.
  async function close() {
    closing ??= mysqlPool.end();
    return closing;
  }

  return {
    config,
    logger,
    mysqlPool,
    qdrantClient,
    getOpenAIClient,
    embedder,
    languageModel,
    toolRegistry,
    repositories,
    vectorIndexes,
    graphApi,
    eventDispatcher,
    useCases,
    healthChecks,
    close,
  };
}
