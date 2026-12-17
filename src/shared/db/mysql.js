import mysql from 'mysql2/promise';

function connectionOptions({ host, port, name, user, password }) {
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

export function isDuplicateKeyError(err) {
  return err?.code === 'ER_DUP_ENTRY';
}
