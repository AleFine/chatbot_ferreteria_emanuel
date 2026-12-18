import { signPayload } from '../../../src/modules/channels/messenger/http/webhook-signature.js';

export const MESSENGER_ENV = Object.freeze({
  META_APP_SECRET: 'app-secret-de-prueba',
  META_PAGE_ACCESS_TOKEN: 'token-de-pagina-de-prueba',
  META_VERIFY_TOKEN: 'token-de-verificacion-de-prueba',
});

export const PAGE_ID = '100200300';

// Webhook de página con un mensaje de texto por cada { psid, mid, text }.
export function textWebhook(...messages) {
  return {
    object: 'page',
    entry: [
      {
        id: PAGE_ID,
        time: 1765990000000,
        messaging: messages.map(({ psid, mid, text }) => ({
          sender: { id: psid },
          recipient: { id: PAGE_ID },
          timestamp: 1765990000000,
          message: { mid, text },
        })),
      },
    ],
  };
}

// Serializa como Meta, con los caracteres no ASCII escapados, y firma los bytes enviados.
export function signedPayload(body, appSecret = MESSENGER_ENV.META_APP_SECRET) {
  const raw =
    typeof body === 'string'
      ? body
      : JSON.stringify(body).replace(
          /[\u007f-\uffff]/g,
          (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
        );
  return { raw, signature: signPayload(Buffer.from(raw), appSecret) };
}

export function postWebhook(agent, body, { signature, contentType = 'application/json' } = {}) {
  const payload = signedPayload(body);
  const request = agent.post('/webhooks/messenger').set('Content-Type', contentType);
  const header = signature === undefined ? payload.signature : signature;
  if (header !== null) request.set('X-Hub-Signature-256', header);
  return request.send(payload.raw);
}
