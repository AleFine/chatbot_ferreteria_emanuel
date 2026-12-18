// Send API de Messenger sobre /me/messages; el token de página identifica a la página emisora.
export function createMessengerSendApi({ graphApi }) {
  // text admite hasta 2000 caracteres.
  function sendText(psid, text) {
    return graphApi.post('/me/messages', {
      recipient: { id: psid },
      messaging_type: 'RESPONSE',
      message: { text },
    });
  }

  // action: mark_seen | typing_on | typing_off.
  function sendAction(psid, action) {
    return graphApi.post('/me/messages', { recipient: { id: psid }, sender_action: action });
  }

  return { sendText, sendAction };
}
