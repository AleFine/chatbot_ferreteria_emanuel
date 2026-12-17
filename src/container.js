import { createMysqlPool, pingMysql } from './shared/db/mysql.js';
import { createLogger } from './shared/logger.js';
import { createQdrantClient, pingQdrant } from './shared/vector/qdrant.js';

// Raíz de composición: crea las dependencias compartidas de la aplicación.
export function buildContainer(config) {
  const logger = createLogger(config);
  const mysqlPool = createMysqlPool(config.db);
  const qdrantClient = createQdrantClient(config.qdrant);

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

  return { config, logger, mysqlPool, qdrantClient, healthChecks, close };
}
