import { Router } from 'express';
import { z } from 'zod';
import { NotFoundError } from '../../../shared/errors/index.js';
import { booleanQuery, idSchema } from '../../../shared/http/validation.js';

const paramsSchema = z.object({ id: idSchema });
const querySchema = z.object({ includeTools: booleanQuery(false) });

// Las filas de herramientas muestran su nombre y payload; el resto, su contenido.
function toMessageResponse({ id, role, content, toolName, payload, createdAt }) {
  if (role === 'tool') return { id, role, toolName, payload, createdAt };
  return { id, role, content, createdAt };
}

// GET /:id/messages?includeTools=true|false → historial en orden cronológico.
export function createConversationsRouter({ conversations, messages }) {
  const router = Router();

  router.get('/:id/messages', async (req, res) => {
    const { id } = paramsSchema.parse(req.params);
    const { includeTools } = querySchema.parse(req.query);

    const conversation = await conversations.findById(id);
    if (!conversation) throw new NotFoundError(`No existe la conversación ${id}`);

    const history = await messages.findByConversationId(id, { includeTools });
    res.json({ data: history.map(toMessageResponse) });
  });

  return router;
}
