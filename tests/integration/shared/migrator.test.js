import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  dropAllTables,
  migrate,
  readSqlFiles,
  seed,
  withMigrationConnection,
} from '../../../src/shared/db/migrator.js';
import { decimalToCents } from '../../../src/shared/money.js';
import { countRows, testDbConfig } from '../helpers/database.js';

const dbConfig = testDbConfig();

const EXPECTED_TABLES = [
  'conversations',
  'customers',
  'faqs',
  'messages',
  'order_items',
  'orders',
  'pending_questions',
  'products',
  'schema_migrations',
];

const EXPECTED_PRODUCTS = [
  ['CEM-PORTLAND-I-42KG', 2850, 10],
  ['FIE-CORRUGADO-1-2-9M', 3200, 10],
  ['CLA-ACERO-2-1KG', 990, 10],
  ['PIN-LATEX-BLANCA-1GL', 4500, 5],
  ['BRO-SINTETICA-2', 850, 5],
  ['TAL-PERCUTOR-710W', 18900, 3],
  ['CIN-METRICA-5M', 1700, 8],
  ['LLA-STILLSON-14', 4600, 1],
  ['GUA-NITRILO-PAR', 1150, 1],
  ['FOC-LED-12W-E27', 790, 4],
];

const withConnection = (work) => withMigrationConnection(dbConfig, work);

describe('migraciones', () => {
  let firstRun;

  // Parte de un esquema vacío; al terminar lo deja con datos semilla para las demás pruebas.
  beforeAll(async () => {
    firstRun = await withConnection(async (connection) => {
      await dropAllTables(connection, dbConfig.name);
      return migrate(connection);
    });
  });

  afterAll(() => withConnection((connection) => seed(connection)));

  it('aplica todas las migraciones en orden sobre un esquema vacío', async () => {
    const files = await readSqlFiles(MIGRATIONS_DIR);

    expect(firstRun).toEqual(files.map((file) => file.name).sort());

    await withConnection(async (connection) => {
      const [tables] = await connection.query(
        `SELECT table_name AS name FROM information_schema.tables
         WHERE table_schema = ? ORDER BY table_name`,
        [dbConfig.name],
      );
      const [records] = await connection.query(
        'SELECT name, checksum FROM schema_migrations ORDER BY name',
      );

      expect(tables.map((table) => table.name)).toEqual(EXPECTED_TABLES);
      expect(records).toEqual(
        files
          .map(({ name, checksum }) => ({ name, checksum }))
          .sort((a, b) => (a.name < b.name ? -1 : 1)),
      );
    });
  });

  it('no aplica nada al ejecutarse de nuevo', async () => {
    const secondRun = await withConnection((connection) => migrate(connection));

    expect(secondRun).toEqual([]);
  });

  it('los seeds son idempotentes y cargan los valores exactos', async () => {
    await withConnection(async (connection) => {
      await seed(connection);
      await seed(connection);

      const [products] = await connection.query(
        'SELECT sku, price, stock FROM products ORDER BY id',
      );

      expect(await countRows(connection, 'products')).toBe(10);
      expect(await countRows(connection, 'faqs')).toBe(11);
      expect(
        products.map((product) => [product.sku, decimalToCents(product.price), product.stock]),
      ).toEqual(EXPECTED_PRODUCTS);
    });
  });
});
