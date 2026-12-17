import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { createMysqlPool } from '../../../src/shared/db/mysql.js';

export function testDbConfig() {
  return inject('dbConfig');
}

export function createTestPool() {
  return createMysqlPool(testDbConfig());
}

// Genera un identificador externo único para aislar los datos de cada prueba.
export function uniqueExternalId(prefix = 'test') {
  return `${prefix}-${randomUUID()}`;
}

export async function countRows(db, table, whereClause = '1 = 1', params = []) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS total FROM ${table} WHERE ${whereClause}`,
    params,
  );
  return rows[0].total;
}
