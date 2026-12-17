import { assertPage, DEFAULT_PAGE_SIZE } from '../../../shared/pagination.js';
import { PENDING_QUESTION_STATUSES } from '../domain/pending-question.js';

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

  // Página de preguntas de la más antigua a la más reciente, con filtro opcional por estado.
  async function list({ status, limit = DEFAULT_PAGE_SIZE, offset = 0 } = {}) {
    assertPage({ limit, offset });
    if (status !== undefined && !PENDING_QUESTION_STATUSES.includes(status)) {
      throw new RangeError(`Estado de pregunta desconocido: ${status}`);
    }

    const where = status === undefined ? '1 = 1' : 'status = ?';
    const params = status === undefined ? [] : [status];

    const [[{ total }]] = await db.execute(
      `SELECT COUNT(*) AS total FROM pending_questions WHERE ${where}`,
      params,
    );
    const [rows] = await db.execute(
      `SELECT ${PENDING_QUESTION_COLUMNS} FROM pending_questions
       WHERE ${where}
       ORDER BY created_at, id
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return { pendingQuestions: rows.map(mapPendingQuestionRow), total: Number(total) };
  }

  return { create, findByStatus, list };
}
