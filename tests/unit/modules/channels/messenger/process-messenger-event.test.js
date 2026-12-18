import { describe, expect, it, vi } from 'vitest';
import {
  createProcessMessengerEvent,
  toExternalMessageId,
} from '../../../../../src/modules/channels/messenger/application/process-messenger-event.js';
import {
  PROCESSING_ERROR_REPLY,
  UNSUPPORTED_MESSAGE_REPLY,
} from '../../../../../src/modules/channels/messenger/domain/replies.js';
import { createKeyedQueue } from '../../../../../src/shared/concurrency/keyed-queue.js';
import { ExternalServiceError } from '../../../../../src/shared/errors/index.js';
import { createFakeLogger } from '../../../helpers/fake-logger.js';

const PSID = '7001002003004005';

// Send API falsa que registra cada llamada en orden: ['action', psid, action] o ['text', psid, text].
function createFakeSendApi({ failActions = false, failTexts = false } = {}) {
  const calls = [];
  return {
    calls,
    async sendAction(psid, action) {
      calls.push(['action', psid, action]);
      if (failActions) throw new ExternalServiceError('falló', { code: 'MESSENGER_UNAVAILABLE' });
    },
    async sendText(psid, text) {
      calls.push(['text', psid, text]);
      if (failTexts)
        throw new ExternalServiceError('falló', { code: 'MESSENGER_USER_UNAVAILABLE' });
    },
  };
}

function setup({ result, handle, sendApi = createFakeSendApi() } = {}) {
  const logger = createFakeLogger();
  const handleIncomingMessage = vi.fn(
    handle ??
      (async () =>
        result ?? { conversationId: 7, replies: ['Hola'], duplicate: false, agent: null }),
  );
  const processEvent = createProcessMessengerEvent({
    handleIncomingMessage,
    sendApi,
    queue: createKeyedQueue(),
    logger,
  });
  return { processEvent, handleIncomingMessage, sendApi, logger };
}

const textEvent = (text, mid = 'm_1') => ({ type: 'message', psid: PSID, mid, text, timestamp: 1 });

describe('processMessengerEvent', () => {
  it('marca como visto, escribe, envía las respuestas en orden y deja de escribir', async () => {
    const { processEvent, handleIncomingMessage, sendApi } = setup({
      result: {
        conversationId: 7,
        replies: ['Hola, ¿en qué puedo ayudarte hoy?', 'El taladro cuesta S/ 189.00.'],
        duplicate: false,
        agent: {},
      },
    });

    await processEvent(textEvent('hola, ¿precio del taladro?'));

    expect(handleIncomingMessage).toHaveBeenCalledWith({
      channel: 'messenger',
      externalUserId: PSID,
      text: 'hola, ¿precio del taladro?',
      externalMessageId: 'm_1',
      event: 'message',
    });
    expect(sendApi.calls).toEqual([
      ['action', PSID, 'mark_seen'],
      ['action', PSID, 'typing_on'],
      ['text', PSID, 'Hola, ¿en qué puedo ayudarte hoy?'],
      ['text', PSID, 'El taladro cuesta S/ 189.00.'],
      ['action', PSID, 'typing_off'],
    ]);
  });

  it('envía get_started sin texto al caso de uso', async () => {
    const { processEvent, handleIncomingMessage } = setup();

    await processEvent({ type: 'get_started', psid: PSID, mid: null, timestamp: 1 });

    expect(handleIncomingMessage).toHaveBeenCalledWith({
      channel: 'messenger',
      externalUserId: PSID,
      text: '',
      externalMessageId: null,
      event: 'get_started',
    });
  });

  it('parte en varios mensajes una respuesta de más de 2000 caracteres', async () => {
    const paragraph = 'a'.repeat(1500);
    const { processEvent, sendApi } = setup({
      result: { conversationId: 7, replies: [`${paragraph}\n\n${paragraph}`], duplicate: false },
    });

    await processEvent(textEvent('lista de precios'));

    const texts = sendApi.calls.filter(([kind]) => kind === 'text').map(([, , text]) => text);
    expect(texts).toEqual([paragraph, paragraph]);
  });

  it('no envía respuestas si el mensaje es un duplicado', async () => {
    const { processEvent, sendApi, logger } = setup({
      result: { conversationId: null, replies: [], duplicate: true, agent: null },
    });

    await processEvent(textEvent('hola'));

    expect(sendApi.calls.filter(([kind]) => kind === 'text')).toEqual([]);
    expect(sendApi.calls.at(-1)).toEqual(['action', PSID, 'typing_off']);
    expect(logger.info).toHaveBeenCalledWith(
      { mid: 'm_1', eventType: 'message' },
      'Mensaje de Messenger repetido: no se responde',
    );
  });

  it('registra el error y envía la disculpa fija si el caso de uso falla', async () => {
    const failure = new Error('base de datos caída');
    const { processEvent, sendApi, logger } = setup({
      handle: async () => {
        throw failure;
      },
    });

    await processEvent(textEvent('hola'));

    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, mid: 'm_1', eventType: 'message' },
      'No se pudo atender el mensaje de Messenger',
    );
    expect(sendApi.calls).toEqual([
      ['action', PSID, 'mark_seen'],
      ['action', PSID, 'typing_on'],
      ['text', PSID, PROCESSING_ERROR_REPLY],
      ['action', PSID, 'typing_off'],
    ]);
  });

  it('responde a un adjunto no soportado con el texto fijo sin llamar al caso de uso', async () => {
    const { processEvent, handleIncomingMessage, sendApi } = setup();

    await processEvent({ type: 'unsupported', psid: PSID, mid: 'm_img', timestamp: 1 });

    expect(handleIncomingMessage).not.toHaveBeenCalled();
    expect(sendApi.calls).toEqual([
      ['action', PSID, 'mark_seen'],
      ['action', PSID, 'typing_on'],
      ['text', PSID, UNSUPPORTED_MESSAGE_REPLY],
      ['action', PSID, 'typing_off'],
    ]);
  });

  it('sigue con la respuesta aunque fallen los indicadores', async () => {
    const sendApi = createFakeSendApi({ failActions: true });
    const { processEvent, logger } = setup({ sendApi });

    await processEvent(textEvent('hola'));

    expect(sendApi.calls.filter(([kind]) => kind === 'text')).toEqual([['text', PSID, 'Hola']]);
    expect(logger.warn).toHaveBeenCalledTimes(3);
  });

  it('registra el fallo del envío y deja de escribir igualmente', async () => {
    const sendApi = createFakeSendApi({ failTexts: true });
    const { processEvent, logger } = setup({
      sendApi,
      result: { conversationId: 7, replies: ['uno', 'dos'], duplicate: false },
    });

    await expect(processEvent(textEvent('hola'))).resolves.toBeUndefined();

    expect(sendApi.calls.filter(([kind]) => kind === 'text')).toEqual([['text', PSID, 'uno']]);
    expect(sendApi.calls.at(-1)).toEqual(['action', PSID, 'typing_off']);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ mid: 'm_1', conversationId: 7 }),
      'No se pudo enviar la respuesta por Messenger',
    );
  });

  it('procesa de a uno los eventos de una misma persona', async () => {
    const order = [];
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const { processEvent } = setup({
      handle: async ({ text }) => {
        order.push(`inicio ${text}`);
        if (text === 'primero') await gate;
        order.push(`fin ${text}`);
        return { conversationId: 1, replies: [text], duplicate: false };
      },
    });

    const first = processEvent(textEvent('primero', 'm_a'));
    const second = processEvent(textEvent('segundo', 'm_b'));
    await new Promise((resolve) => setImmediate(resolve));
    release();
    await Promise.all([first, second]);

    expect(order).toEqual(['inicio primero', 'fin primero', 'inicio segundo', 'fin segundo']);
  });
});

describe('toExternalMessageId', () => {
  it('conserva el mid si cabe en la columna', () => {
    const mid = `m_${'a'.repeat(126)}`;

    expect(toExternalMessageId(mid)).toBe(mid);
  });

  it('usa un hash estable si el mid supera 128 caracteres', () => {
    const mid = `m_${'a'.repeat(200)}`;

    expect(toExternalMessageId(mid)).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(toExternalMessageId(mid)).toBe(toExternalMessageId(mid));
  });

  it('devuelve null sin mid', () => {
    expect(toExternalMessageId(null)).toBeNull();
  });
});
