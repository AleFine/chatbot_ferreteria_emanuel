import path from 'node:path';
import { loadConfig } from '../../src/config/env.js';
import {
  dropAllTables,
  migrate,
  seed,
  withMigrationConnection,
} from '../../src/shared/db/migrator.js';

const ENV_FILE = path.resolve(import.meta.dirname, '../../.env');

function loadEnvFileIfExists() {
  try {
    process.loadEnvFile(ENV_FILE);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

// Reinicia la base de datos de pruebas con migraciones y seeds, y comparte su configuración.
export default async function setup(project) {
  loadEnvFileIfExists();

  const testDbName = process.env.DB_TEST_NAME;
  if (!testDbName) {
    throw new Error('Define DB_TEST_NAME para ejecutar las pruebas de integración');
  }
  if (testDbName === process.env.DB_NAME) {
    throw new Error(
      'DB_TEST_NAME debe ser distinta de DB_NAME para no borrar la base de desarrollo',
    );
  }

  const { db } = loadConfig({ ...process.env, DB_NAME: testDbName });
  await withMigrationConnection(db, async (connection) => {
    await dropAllTables(connection, db.name);
    await migrate(connection);
    await seed(connection);
  });

  project.provide('dbConfig', { ...db });
}
