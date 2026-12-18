// Payload del botón Empezar configurado con npm run messenger:setup.
export const GET_STARTED_PAYLOAD = 'GET_STARTED';

export const EVENT_TYPES = Object.freeze({
  message: 'message',
  getStarted: 'get_started',
  unsupported: 'unsupported',
});

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function fromMessage(message, base) {
  if (message.is_echo) return null;
  const mid = nonEmptyString(message.mid);
  // En una respuesta rápida, text es el título del botón elegido.
  const text = nonEmptyString(message.text);
  if (text) return { type: EVENT_TYPES.message, ...base, mid, text };
  if (Array.isArray(message.attachments) && message.attachments.length > 0) {
    return { type: EVENT_TYPES.unsupported, ...base, mid };
  }
  return null;
}

function fromPostback(postback, base) {
  const mid = nonEmptyString(postback.mid);
  const title = nonEmptyString(postback.title);
  // El título se guarda como mensaje del cliente; así un reintento del mismo mid se deduplica.
  if (postback.payload === GET_STARTED_PAYLOAD) {
    return { type: EVENT_TYPES.getStarted, ...base, mid, ...(title && { text: title }) };
  }
  return title ? { type: EVENT_TYPES.message, ...base, mid, text: title } : null;
}

function toEvent(messaging, pageId) {
  if (!isObject(messaging)) return null;
  const psid = nonEmptyString(messaging.sender?.id);
  // Los mensajes que envía la propia página no se atienden.
  if (!psid || psid === pageId) return null;

  const base = {
    psid,
    timestamp: Number.isFinite(messaging.timestamp) ? messaging.timestamp : null,
  };
  if (isObject(messaging.message)) return fromMessage(messaging.message, base);
  if (isObject(messaging.postback)) return fromPostback(messaging.postback, base);
  return null;
}

/**
 * Extrae los eventos que el bot atiende de un webhook de Messenger, en el orden recibido:
 * { type: 'message' | 'get_started' | 'unsupported', psid, mid, text?, timestamp }.
 * Ignora ecos, confirmaciones de lectura y entrega, y cualquier entrada mal formada.
 */
export function parseWebhookEvents(body) {
  if (!isObject(body) || body.object !== 'page' || !Array.isArray(body.entry)) return [];

  return body.entry.flatMap((entry) => {
    if (!isObject(entry) || !Array.isArray(entry.messaging)) return [];
    const pageId = nonEmptyString(entry.id);
    return entry.messaging.map((messaging) => toEvent(messaging, pageId)).filter(Boolean);
  });
}
