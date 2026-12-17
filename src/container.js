import { createIndexProducts } from './modules/catalog/application/index-products.js';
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
import { createMysqlPendingQuestionRepository } from './modules/support/infrastructure/mysql-pending-question-repository.js';
import { createOpenAIClientProvider } from './shared/ai/openai-client.js';
import { createOpenAIEmbedder } from './shared/ai/openai-embedder.js';
import { createMysqlPool, pingMysql } from './shared/db/mysql.js';
import { createLogger } from './shared/logger.js';
import { createQdrantClient, pingQdrant } from './shared/vector/qdrant.js';

// Raíz de composición: crea las dependencias compartidas de la aplicación.
export function buildContainer(config) {
  const logger = createLogger(config);
  const mysqlPool = createMysqlPool(config.db);
  const qdrantClient = createQdrantClient(config.qdrant);
  const getOpenAIClient = createOpenAIClientProvider(config.openai);
  const embedder = createOpenAIEmbedder({ getClient: getOpenAIClient, ...config.embeddings });

  const repositories = {
    products: createMysqlProductRepository(mysqlPool),
    faqs: createMysqlFaqRepository(mysqlPool),
    customers: createMysqlCustomerRepository(mysqlPool),
    conversations: createMysqlConversationRepository(mysqlPool),
    messages: createMysqlMessageRepository(mysqlPool),
    pendingQuestions: createMysqlPendingQuestionRepository(mysqlPool),
  };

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
  };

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
    repositories,
    vectorIndexes,
    useCases,
    healthChecks,
    close,
  };
}
