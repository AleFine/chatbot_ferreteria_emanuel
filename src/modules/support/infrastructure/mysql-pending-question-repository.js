const PENDING_QUESTION_COLUMNS =
  'id, customer_id, conversation_id, question, status, answer, created_at, answered_at';

export function mapPendingQuestionRow(row) {
  return {
    id: row.id,
    customerId: row.customer_id,
    conversationId: row.conversation_id,
    question: row.question,
    status: row.status,
    answer: row.answer,
    createdAt: row.created_at,
    answeredAt: row.answered_at,
  };
}

export function createMysqlPendingQuestionRepository(db) {
  async function findById(id) {
    const [rows] = await db.execute(
      `SELECT ${PENDING_QUESTION_COLUMNS} FROM pending_questions WHERE id = ?`,
      [id],
    );
    return rows.length > 0 ? mapPendingQuestionRow(rows[0]) : null;
  }

  async function create({ customerId, conversationId = null, question }) {
    const [result] = await db.execute(
      'INSERT INTO pending_questions (customer_id, conversation_id, question) VALUES (?, ?, ?)',
      [customerId, conversationId, question],
    );
    return findById(result.insertId);
  }

  // Lista las preguntas con el estado indicado, de la más antigua a la más reciente.
  async function findByStatus(status) {
    const [rows] = await db.execute(
      `SELECT ${PENDING_QUESTION_COLUMNS} FROM pending_questions
       WHERE status = ?
       ORDER BY created_at, id`,
      [status],
    );
    return rows.map(mapPendingQuestionRow);
  }

  return { create, findByStatus };
}
