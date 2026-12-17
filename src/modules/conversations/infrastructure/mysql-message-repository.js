import { isDuplicateKeyError } from '../../../shared/db/mysql.js';

const MESSAGE_COLUMNS =
  'id, conversation_id, role, content, tool_name, tool_call_id, payload, external_id, created_at';

// mysql2 entrega las columnas JSON ya convertidas a objetos.
export function mapMessageRow(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    toolName: row.tool_name,
    toolCallId: row.tool_call_id,
    payload: row.payload,
    externalId: row.external_id,
    createdAt: row.created_at,
  };
}

export function createMysqlMessageRepository(db) {
  // Inserta el mensaje; si su external_id ya existe lo marca como duplicado sin fallar.
  async function append({
    conversationId,
    role,
    content = null,
    toolName = null,
    toolCallId = null,
    payload = null,
    externalId = null,
  }) {
    try {
      const [result] = await db.execute(
        `INSERT INTO messages
           (conversation_id, role, content, tool_name, tool_call_id, payload, external_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          conversationId,
          role,
          content,
          toolName,
          toolCallId,
          payload === null ? null : JSON.stringify(payload),
          externalId,
        ],
      );
      return { id: result.insertId, duplicate: false };
    } catch (err) {
      if (externalId !== null && isDuplicateKeyError(err)) {
        return { id: null, duplicate: true };
      }
      throw err;
    }
  }

  async function existsByExternalId(externalId) {
    const [rows] = await db.execute('SELECT 1 FROM messages WHERE external_id = ? LIMIT 1', [
      externalId,
    ]);
    return rows.length > 0;
  }

  // Devuelve los últimos `limit` mensajes en orden cronológico.
  async function findRecentByConversationId(conversationId, limit) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError(`El límite debe ser un entero positivo: ${String(limit)}`);
    }

    const [rows] = await db.execute(
      `SELECT ${MESSAGE_COLUMNS} FROM (
         SELECT ${MESSAGE_COLUMNS} FROM messages
         WHERE conversation_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ?
       ) AS recent
       ORDER BY created_at, id`,
      [conversationId, limit],
    );
    return rows.map(mapMessageRow);
  }

  // Historial completo en orden cronológico; las filas de herramientas solo si se piden.
  async function findByConversationId(conversationId, { includeTools = false } = {}) {
    const roleFilter = includeTools ? '' : "AND role <> 'tool'";
    const [rows] = await db.execute(
      `SELECT ${MESSAGE_COLUMNS} FROM messages
       WHERE conversation_id = ? ${roleFilter}
       ORDER BY created_at, id`,
      [conversationId],
    );
    return rows.map(mapMessageRow);
  }

  return { append, existsByExternalId, findRecentByConversationId, findByConversationId };
}
