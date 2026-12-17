import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { loadConfig } from '../../src/config/env.js';
import {
  dropAllTables,
  migrate,
  seed,
  withMigrationConnection,
} from '../../src/shared/db/migrator.js';
import { createQdrantClient } from '../../src/shared/vector/qdrant.js';

const ENV_FILE = path.resolve(import.meta.dirname, '../../.env');

function loadEnvFileIfExists() {
  try {
    process.loadEnvFile(ENV_FILE);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

async function deleteCollectionsWithPrefix(client, prefix) {
  const { collections } = await client.getCollections();
  for (const { name } of collections.filter((collection) => collection.name.startsWith(prefix))) {
    await client.deleteCollection(name);
  }
}

// Reinicia la base de datos de pruebas con migraciones y seeds, y comparte su configuración.
// Las colecciones de Qdrant de cada ejecución llevan un prefijo propio y se eliminan al terminar.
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

  const { db, qdrant } = loadConfig({ ...process.env, DB_NAME: testDbName });
  await withMigrationConnection(db, async (connection) => {
    await dropAllTables(connection, db.name);
    await migrate(connection);
    await seed(connection);
  });

  const collectionPrefix = `test_${randomBytes(4).toString('hex')}_`;
  project.provide('dbConfig', { ...db });
  project.provide('qdrantConfig', { url: qdrant.url, apiKey: qdrant.apiKey, collectionPrefix });

  return () => deleteCollectionsWithPrefix(createQdrantClient(qdrant), collectionPrefix);
}
