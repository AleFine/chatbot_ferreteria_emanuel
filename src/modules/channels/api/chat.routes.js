import { Router } from 'express';
import { z } from 'zod';
import { MAX_MESSAGE_LENGTH } from '../../assistant/application/handle-incoming-message.js';

export const API_CHANNEL = 'api';
// Prefijo de los ids de mensaje del canal para no chocar con los de otros canales.
export const API_MESSAGE_ID_PREFIX = 'api:';

const MAX_USER_ID_LENGTH = 64;
const MAX_EXTERNAL_MESSAGE_ID_LENGTH = 128;
const MAX_MESSAGE_ID_LENGTH = MAX_EXTERNAL_MESSAGE_ID_LENGTH - API_MESSAGE_ID_PREFIX.length;

function textField(name, maxLength) {
  return z
    .string({ error: `${name} debe ser un texto` })
    .trim()
    .min(1, `${name} no puede estar vacío`)
    .max(maxLength, `${name} admite hasta ${maxLength} caracteres`);
}

const chatMessageSchema = z.object(
  {
    userId: textField('userId', MAX_USER_ID_LENGTH),
    text: textField('text', MAX_MESSAGE_LENGTH),
    messageId: textField('messageId', MAX_MESSAGE_ID_LENGTH).optional(),
  },
  { error: 'El cuerpo debe ser un objeto JSON' },
);

// POST /messages: { userId, text, messageId? } → { conversationId, replies, duplicate }.
export function createChatRouter({ handleIncomingMessage, rateLimiter }) {
  const router = Router();

  router.post('/messages', rateLimiter, async (req, res) => {
    const { userId, text, messageId } = chatMessageSchema.parse(req.body);

    const { conversationId, replies, duplicate } = await handleIncomingMessage({
      channel: API_CHANNEL,
      externalUserId: userId,
      text,
      externalMessageId: messageId === undefined ? null : `${API_MESSAGE_ID_PREFIX}${messageId}`,
      event: 'message',
    });

    res.json({ conversationId, replies, duplicate });
  });

  return router;
}
