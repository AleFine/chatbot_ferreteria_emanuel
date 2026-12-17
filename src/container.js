import { createMysqlProductRepository } from './modules/catalog/infrastructure/mysql-product-repository.js';
import { createMysqlConversationRepository } from './modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from './modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from './modules/customers/infrastructure/mysql-customer-repository.js';
import { createMysqlFaqRepository } from './modules/knowledge/infrastructure/mysql-faq-repository.js';
import { createMysqlPendingQuestionRepository } from './modules/support/infrastructure/mysql-pending-question-repository.js';
import { createMysqlPool, pingMysql } from './shared/db/mysql.js';
import { createLogger } from './shared/logger.js';
import { createQdrantClient, pingQdrant } from './shared/vector/qdrant.js';

// Raíz de composición: crea las dependencias compartidas de la aplicación.
export function buildContainer(config) {
  const logger = createLogger(config);
  const mysqlPool = createMysqlPool(config.db);
  const qdrantClient = createQdrantClient(config.qdrant);

  const repositories = {
    products: createMysqlProductRepository(mysqlPool),
    faqs: createMysqlFaqRepository(mysqlPool),
    customers: createMysqlCustomerRepository(mysqlPool),
    conversations: createMysqlConversationRepository(mysqlPool),
    messages: createMysqlMessageRepository(mysqlPool),
    pendingQuestions: createMysqlPendingQuestionRepository(mysqlPool),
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

  return { config, logger, mysqlPool, qdrantClient, repositories, healthChecks, close };
}
