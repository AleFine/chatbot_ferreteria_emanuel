const CONVERSATION_COLUMNS = 'id, customer_id, status, started_at, last_message_at';

export function mapConversationRow(row) {
  return {
    id: row.id,
    customerId: row.customer_id,
    status: row.status,
    startedAt: row.started_at,
    lastMessageAt: row.last_message_at,
  };
}

export function createMysqlConversationRepository(db) {
  async function findById(id) {
    const [rows] = await db.execute(
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations WHERE id = ?`,
      [id],
    );
    return rows.length > 0 ? mapConversationRow(rows[0]) : null;
  }

  // Devuelve la conversación activa más reciente del cliente.
  async function findActiveByCustomerId(customerId) {
    const [rows] = await db.execute(
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations
       WHERE customer_id = ? AND status = 'active'
       ORDER BY last_message_at DESC, id DESC
       LIMIT 1`,
      [customerId],
    );
    return rows.length > 0 ? mapConversationRow(rows[0]) : null;
  }

  async function create(customerId) {
    const [result] = await db.execute('INSERT INTO conversations (customer_id) VALUES (?)', [
      customerId,
    ]);
    return findById(result.insertId);
  }

  async function touch(id, at = new Date()) {
    await db.execute('UPDATE conversations SET last_message_at = ? WHERE id = ?', [at, id]);
  }

  async function close(id) {
    await db.execute("UPDATE conversations SET status = 'closed' WHERE id = ?", [id]);
  }

  return { findById, findActiveByCustomerId, create, touch, close };
}
