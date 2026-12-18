import { createHash } from 'node:crypto';
import { splitMessage } from '../domain/message-chunks.js';
import { PROCESSING_ERROR_REPLY, UNSUPPORTED_MESSAGE_REPLY } from '../domain/replies.js';
import { EVENT_TYPES } from '../domain/webhook-events.js';

export const MESSENGER_CHANNEL = 'messenger';

export const SENDER_ACTIONS = Object.freeze({
  markSeen: 'mark_seen',
  typingOn: 'typing_on',
  typingOff: 'typing_off',
});

const MAX_EXTERNAL_MESSAGE_ID_LENGTH = 128;

// El mid se guarda tal cual; si no cabe en la columna se usa su SHA-256, también estable.
export function toExternalMessageId(mid) {
  if (!mid) return null;
  if (mid.length <= MAX_EXTERNAL_MESSAGE_ID_LENGTH) return mid;
  return `sha256:${createHash('sha256').update(mid).digest('hex')}`;
}

/**
 * Atiende un evento de Messenger: marca el mensaje como visto, muestra "escribiendo", obtiene las
 * respuestas del asistente y las envía en orden. Los eventos de una misma persona van de a uno.
 * sendApi: { sendText(psid, text), sendAction(psid, action) }.
 */
export function createProcessMessengerEvent({ handleIncomingMessage, sendApi, queue, logger }) {
  // Los indicadores son accesorios: si fallan, se registra y se sigue.
  async function trySendAction(psid, action, mid) {
    try {
      await sendApi.sendAction(psid, action);
    } catch (err) {
      logger.warn({ err, action, mid }, 'No se pudo enviar el indicador a Messenger');
    }
  }

  // Devuelve { replies, conversationId, duplicate }; ante un error, la disculpa fija.
  async function resolveReplies(event) {
    if (event.type === EVENT_TYPES.unsupported) {
      return { replies: [UNSUPPORTED_MESSAGE_REPLY], conversationId: null, duplicate: false };
    }
    try {
      return await handleIncomingMessage({
        channel: MESSENGER_CHANNEL,
        externalUserId: event.psid,
        text: event.text ?? '',
        externalMessageId: toExternalMessageId(event.mid),
        event: event.type === EVENT_TYPES.getStarted ? 'get_started' : 'message',
      });
    } catch (err) {
      logger.error(
        { err, mid: event.mid, eventType: event.type },
        'No se pudo atender el mensaje de Messenger',
      );
      return { replies: [PROCESSING_ERROR_REPLY], conversationId: null, duplicate: false };
    }
  }

  // Envía cada respuesta en orden, partida en mensajes de hasta 2000 caracteres.
  async function sendReplies(psid, replies) {
    let sent = 0;
    for (const reply of replies) {
      for (const chunk of splitMessage(reply)) {
        await sendApi.sendText(psid, chunk);
        sent += 1;
      }
    }
    return sent;
  }

  async function handle(event) {
    const { psid, mid, type: eventType } = event;
    await trySendAction(psid, SENDER_ACTIONS.markSeen, mid);
    await trySendAction(psid, SENDER_ACTIONS.typingOn, mid);
    try {
      const { replies, conversationId, duplicate } = await resolveReplies(event);
      if (duplicate) {
        logger.info({ mid, eventType }, 'Mensaje de Messenger repetido: no se responde');
        return;
      }
      try {
        const messages = await sendReplies(psid, replies);
        logger.info(
          { mid, eventType, conversationId, messages },
          'Respuesta enviada por Messenger',
        );
      } catch (err) {
        logger.error(
          { err, mid, eventType, conversationId },
          'No se pudo enviar la respuesta por Messenger',
        );
      }
    } finally {
      await trySendAction(psid, SENDER_ACTIONS.typingOff, mid);
    }
  }

  return function processMessengerEvent(event) {
    return queue.run(`${MESSENGER_CHANNEL}:${event.psid}`, () => handle(event));
  };
}
