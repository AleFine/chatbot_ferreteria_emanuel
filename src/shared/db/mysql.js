import mysql from 'mysql2/promise';

export function createMysqlPool({ host, port, name, user, password, connectionLimit }) {
  return mysql.createPool({
    host,
    port,
    user,
    password,
    database: name,
    connectionLimit,
    waitForConnections: true,
    // Collation por defecto de MySQL 8.4 para evitar mezclas con las columnas.
    charset: 'utf8mb4_0900_ai_ci',
    timezone: 'Z',
    enableKeepAlive: true,
    connectTimeout: 10_000,
  });
}

export async function pingMysql(pool) {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}
