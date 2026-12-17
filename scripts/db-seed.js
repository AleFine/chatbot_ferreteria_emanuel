import { seed, withMigrationConnection } from '../src/shared/db/migrator.js';
import { logSeeds, runDbTask } from './lib/db-task.js';

await runDbTask(async ({ config, logger }) => {
  logger.info(`Cargando datos semilla en la base de datos "${config.db.name}"`);
  const executed = await withMigrationConnection(config.db, (connection) => seed(connection));
  logSeeds(logger, executed);
});
