import { describe, expect, it } from 'vitest';
import {
  GET_STARTED_PAYLOAD,
  parseWebhookEvents,
} from '../../../../../src/modules/channels/messenger/domain/webhook-events.js';

const PAGE_ID = '100200300';
const PSID = '7001002003004005';
const TIMESTAMP = 1765990000000;

function messaging(fields, sender = PSID) {
  return { sender: { id: sender }, recipient: { id: PAGE_ID }, timestamp: TIMESTAMP, ...fields };
}

function webhook(...events) {
  return { object: 'page', entry: [{ id: PAGE_ID, time: TIMESTAMP, messaging: events }] };
}

describe('parseWebhookEvents', () => {
  it('convierte un mensaje de texto en un evento message', () => {
    const body = webhook(messaging({ message: { mid: 'm_1', text: '  ¿Tienen taladros?  ' } }));

    expect(parseWebhookEvents(body)).toEqual([
      { type: 'message', psid: PSID, mid: 'm_1', text: '¿Tienen taladros?', timestamp: TIMESTAMP },
    ]);
  });

  it('usa el texto de una respuesta rápida', () => {
    const body = webhook(
      messaging({ message: { mid: 'm_2', text: 'Sí, confirmo', quick_reply: { payload: 'YES' } } }),
    );

    expect(parseWebhookEvents(body)).toEqual([
      expect.objectContaining({ type: 'message', mid: 'm_2', text: 'Sí, confirmo' }),
    ]);
  });

  it('convierte el postback del botón Empezar en un evento get_started', () => {
    const body = webhook(
      messaging({ postback: { mid: 'm_3', title: 'Empezar', payload: GET_STARTED_PAYLOAD } }),
    );

    expect(parseWebhookEvents(body)).toEqual([
      { type: 'get_started', psid: PSID, mid: 'm_3', text: 'Empezar', timestamp: TIMESTAMP },
    ]);
  });

  it('trata otros postbacks como texto con su título', () => {
    const body = webhook(
      messaging({ postback: { mid: 'm_4', title: 'Ver horarios', payload: 'HOURS' } }),
    );

    expect(parseWebhookEvents(body)).toEqual([
      { type: 'message', psid: PSID, mid: 'm_4', text: 'Ver horarios', timestamp: TIMESTAMP },
    ]);
  });

  it('ignora los postbacks sin título y usa null si no traen mid', () => {
    const body = webhook(
      messaging({ postback: { payload: 'SIN_TITULO' } }),
      messaging({ postback: { title: 'Menú', payload: 'MENU' } }),
    );

    expect(parseWebhookEvents(body)).toEqual([
      { type: 'message', psid: PSID, mid: null, text: 'Menú', timestamp: TIMESTAMP },
    ]);
  });

  it.each([
    ['imagen', [{ type: 'image', payload: { url: 'https://example.com/a.jpg' } }]],
    ['audio', [{ type: 'audio', payload: { url: 'https://example.com/a.mp4' } }]],
    ['sticker', [{ type: 'image', payload: { url: 'https://example.com/s.png', sticker_id: 1 } }]],
  ])('marca como no soportado un adjunto de %s sin texto', (_, attachments) => {
    const body = webhook(messaging({ message: { mid: 'm_5', attachments } }));

    expect(parseWebhookEvents(body)).toEqual([
      { type: 'unsupported', psid: PSID, mid: 'm_5', timestamp: TIMESTAMP },
    ]);
  });

  it('prefiere el texto cuando el mensaje trae texto y adjuntos', () => {
    const body = webhook(
      messaging({
        message: { mid: 'm_6', text: 'Mira esto', attachments: [{ type: 'fallback' }] },
      }),
    );

    expect(parseWebhookEvents(body)).toEqual([
      expect.objectContaining({ type: 'message', text: 'Mira esto' }),
    ]);
  });

  it('ignora ecos, lecturas, entregas, reacciones y mensajes de la propia página', () => {
    const body = webhook(
      messaging({ message: { mid: 'm_echo', text: 'Hola', is_echo: true, app_id: 1 } }),
      messaging({ read: { watermark: TIMESTAMP } }),
      messaging({ delivery: { mids: ['m_1'], watermark: TIMESTAMP } }),
      messaging({ reaction: { mid: 'm_1', action: 'react', emoji: '👍' } }),
      messaging({ message: { mid: 'm_page', text: 'Mensaje de la página' } }, PAGE_ID),
      messaging({ message: { mid: 'm_empty' } }),
    );

    expect(parseWebhookEvents(body)).toEqual([]);
  });

  it('recorre varios entry y varios messaging en el orden recibido', () => {
    const body = {
      object: 'page',
      entry: [
        {
          id: PAGE_ID,
          messaging: [
            messaging({ message: { mid: 'm_a', text: 'uno' } }, 'psid-a'),
            messaging({ read: { watermark: TIMESTAMP } }, 'psid-a'),
            messaging({ message: { mid: 'm_b', text: 'dos' } }, 'psid-b'),
          ],
        },
        {
          id: PAGE_ID,
          messaging: [
            messaging({ postback: { mid: 'm_c', payload: GET_STARTED_PAYLOAD } }, 'psid-c'),
            messaging({ message: { mid: 'm_d', attachments: [{ type: 'video' }] } }, 'psid-a'),
          ],
        },
      ],
    };

    expect(parseWebhookEvents(body).map(({ type, psid, mid }) => [type, psid, mid])).toEqual([
      ['message', 'psid-a', 'm_a'],
      ['message', 'psid-b', 'm_b'],
      ['get_started', 'psid-c', 'm_c'],
      ['unsupported', 'psid-a', 'm_d'],
    ]);
  });

  it.each([
    ['un cuerpo nulo', null],
    ['otro objeto', { object: 'instagram', entry: [] }],
    ['entry que no es lista', { object: 'page', entry: {} }],
  ])('devuelve una lista vacía para %s', (_, body) => {
    expect(parseWebhookEvents(body)).toEqual([]);
  });

  it('descarta las entradas mal formadas sin fallar', () => {
    const body = {
      object: 'page',
      entry: [
        null,
        { id: PAGE_ID },
        { id: PAGE_ID, messaging: [null, 'texto', { sender: {} }, { sender: { id: 42 } }] },
        { id: PAGE_ID, messaging: [messaging({ message: { mid: 'm_ok', text: 'hola' } })] },
      ],
    };

    expect(parseWebhookEvents(body)).toEqual([expect.objectContaining({ mid: 'm_ok' })]);
  });

  it('usa null como timestamp si no es un número', () => {
    const body = webhook({ sender: { id: PSID }, message: { mid: 'm_t', text: 'hola' } });

    expect(parseWebhookEvents(body)[0].timestamp).toBeNull();
  });
});
