import { migrate, withMigrationConnection } from '../src/shared/db/migrator.js';
import { logMigrations, runDbTask } from './lib/db-task.js';

await runDbTask(async ({ config, logger }) => {
  logger.info(`Aplicando migraciones en la base de datos "${config.db.name}"`);
  const applied = await withMigrationConnection(config.db, (connection) => migrate(connection));
  logMigrations(logger, applied);
});
