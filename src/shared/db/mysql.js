import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';

// required cifra sin validar el certificado; verify_identity valida la CA y el nombre del host.
export function sslOptions({ mode = 'required', caPath } = {}) {
  if (mode === 'disabled') return undefined;
  if (mode === 'required') return { rejectUnauthorized: false };
  const verified = { rejectUnauthorized: true, verifyIdentity: true };
  return caPath ? { ...verified, ca: readFileSync(caPath, 'utf8') } : verified;
}

function connectionOptions({ host, port, name, user, password, ssl }) {
  return {
    host,
    port,
    user,
    password,
    database: name,
    // Collation por defecto de MySQL 8.4 para evitar mezclas con las columnas.
    charset: 'utf8mb4_0900_ai_ci',
    timezone: 'Z',
    connectTimeout: 10_000,
    ssl: sslOptions(ssl),
  };
}

export function createMysqlPool(dbConfig) {
  return mysql.createPool({
    ...connectionOptions(dbConfig),
    connectionLimit: dbConfig.connectionLimit,
    waitForConnections: true,
    enableKeepAlive: true,
  });
}

// Conexión independiente del pool para tareas puntuales como migraciones.
export function createMysqlConnection(dbConfig, options = {}) {
  return mysql.createConnection({ ...connectionOptions(dbConfig), ...options });
}

export async function pingMysql(pool) {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}

// Con key, exige que el duplicado sea de ese índice único (MySQL lo nombra como 'tabla.indice').
export function isDuplicateKeyError(err, key) {
  if (err?.code !== 'ER_DUP_ENTRY') return false;
  if (key === undefined) return true;
  const message = String(err.sqlMessage ?? err.message ?? '');
  return message.includes(`.${key}'`) || message.includes(`'${key}'`);
}
