import {
  dropAllTables,
  migrate,
  seed,
  withMigrationConnection,
} from '../src/shared/db/migrator.js';
import { logMigrations, logSeeds, runDbTask } from './lib/db-task.js';

await runDbTask(async ({ config, logger }) => {
  if (config.nodeEnv === 'production') {
    throw new Error('db:reset no está permitido con NODE_ENV=production');
  }

  logger.warn(`Reiniciando la base de datos "${config.db.name}": se eliminarán todas sus tablas`);
  await withMigrationConnection(config.db, async (connection) => {
    const dropped = await dropAllTables(connection, config.db.name);
    logger.info(`${dropped.length} tablas eliminadas`);
    logMigrations(logger, await migrate(connection));
    logSeeds(logger, await seed(connection));
  });
});
