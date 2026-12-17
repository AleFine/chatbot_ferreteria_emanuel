// Ejecuta work dentro de una transacción con una conexión exclusiva del pool.
export async function withTransaction(pool, work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (err) {
    // Si el rollback falla la conexión queda en estado incierto y se descarta del pool.
    await connection.rollback().catch(() => connection.destroy());
    throw err;
  } finally {
    connection.release();
  }
}
