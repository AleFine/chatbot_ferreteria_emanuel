import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { createMysqlConnection } from './mysql.js';

const DATABASE_DIR = path.resolve(import.meta.dirname, '../../../database');

export const MIGRATIONS_DIR = path.join(DATABASE_DIR, 'migrations');
export const SEEDS_DIR = path.join(DATABASE_DIR, 'seeds');

const CREATE_MIGRATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(255) NOT NULL,
    checksum CHAR(64) NOT NULL,
    applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (name)
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci`;

export function checksumOf(sql) {
  return createHash('sha256').update(sql).digest('hex');
}

function byName(a, b) {
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

// Lee los archivos .sql de un directorio con su contenido y checksum.
export async function readSqlFiles(dir) {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.sql'));
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(path.join(dir, name), 'utf8');
      return { name, sql, checksum: checksumOf(sql) };
    }),
  );
}

// Abre una conexión con múltiples sentencias por consulta, necesaria para ejecutar archivos .sql.
export async function withMigrationConnection(dbConfig, work) {
  const connection = await createMysqlConnection(dbConfig, { multipleStatements: true });
  try {
    return await work(connection);
  } finally {
    await connection.end();
  }
}

// Aplica en orden las migraciones pendientes y devuelve sus nombres.
export async function applyMigrations(connection, migrations) {
  await connection.query(CREATE_MIGRATIONS_TABLE);
  const [rows] = await connection.query('SELECT name, checksum FROM schema_migrations');
  const appliedChecksums = new Map(rows.map((row) => [row.name, row.checksum]));

  const pending = [];
  for (const migration of [...migrations].sort(byName)) {
    const appliedChecksum = appliedChecksums.get(migration.name);
    if (appliedChecksum === undefined) {
      pending.push(migration);
    } else if (appliedChecksum !== migration.checksum) {
      throw new Error(
        `La migración ${migration.name} cambió después de aplicarse; crea una migración nueva en lugar de editarla`,
      );
    }
  }

  for (const migration of pending) {
    try {
      await connection.query(migration.sql);
    } catch (err) {
      throw new Error(`Falló la migración ${migration.name}: ${err.message}`, { cause: err });
    }
    await connection.query('INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)', [
      migration.name,
      migration.checksum,
    ]);
  }

  return pending.map((migration) => migration.name);
}

// Ejecuta en orden los archivos de datos semilla y devuelve sus nombres.
export async function applySeeds(connection, seeds) {
  const ordered = [...seeds].sort(byName);
  for (const seed of ordered) {
    try {
      await connection.query(seed.sql);
    } catch (err) {
      throw new Error(`Falló el seed ${seed.name}: ${err.message}`, { cause: err });
    }
  }
  return ordered.map((seed) => seed.name);
}

// Elimina todas las tablas del esquema indicado y devuelve sus nombres.
export async function dropAllTables(connection, schema) {
  const [rows] = await connection.query(
    `SELECT table_name AS name FROM information_schema.tables
     WHERE table_schema = ? AND table_type = 'BASE TABLE'`,
    [schema],
  );
  if (rows.length === 0) return [];

  const names = rows.map((row) => row.name);
  const qualifiedNames = names.map((name) => `${mysql.escapeId(schema)}.${mysql.escapeId(name)}`);
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    await connection.query(`DROP TABLE IF EXISTS ${qualifiedNames.join(', ')}`);
  } finally {
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
  }
  return names;
}

export async function migrate(connection, dir = MIGRATIONS_DIR) {
  return applyMigrations(connection, await readSqlFiles(dir));
}

export async function seed(connection, dir = SEEDS_DIR) {
  return applySeeds(connection, await readSqlFiles(dir));
}
