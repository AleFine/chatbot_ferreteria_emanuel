import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/shared/logger.js';

// Ejecuta una tarea de base de datos con la configuración y el logger de la aplicación.
export async function runDbTask(task) {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
    return;
  }

  const logger = createLogger(config);
  try {
    await task({ config, logger });
  } catch (err) {
    logger.error({ err }, err.message);
    process.exitCode = 1;
  }
}

export function logMigrations(logger, names) {
  if (names.length === 0) {
    logger.info('No hay migraciones pendientes');
    return;
  }
  for (const name of names) logger.info(`Migración aplicada: ${name}`);
  logger.info(`${names.length} migraciones aplicadas`);
}

export function logSeeds(logger, names) {
  for (const name of names) logger.info(`Seed ejecutado: ${name}`);
  logger.info(`${names.length} archivos de seed ejecutados`);
}
