import { describe, expect, it } from 'vitest';
import { createHandleIncomingMessage } from '../../../../src/modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from '../../../../src/modules/assistant/application/run-agent.js';
import {
  FIRST_CONTACT_GREETING,
  MODEL_UNAVAILABLE_REPLY,
  RETURNING_GREETING,
} from '../../../../src/modules/assistant/domain/replies.js';
import { createAssistantToolRegistry } from '../../../../src/modules/assistant/tools/index.js';
import { createKeyedQueue } from '../../../../src/shared/concurrency/keyed-queue.js';
import { ExternalServiceError, ValidationError } from '../../../../src/shared/errors/index.js';
import { createFakeLogger } from '../../helpers/fake-logger.js';
import { createInMemoryChatStore } from '../../helpers/in-memory-chat-store.js';
import {
  createScriptedLanguageModel,
  textResponse,
  toolCall,
  toolCallsResponse,
} from '../../helpers/scripted-language-model.js';

const HOUR_MS = 3_600_000;
const SYSTEM_PROMPT = 'Instrucciones del asistente';

const drill = {
  id: 6,
  name: 'Taladro Percutor',
  unit: 'unidad',
  price: 'S/ 189.00',
  priceCents: 18900,
  stock: 3,
  inStock: true,
};

function setup(script = [], { contextWindowMessages = 20, conversationIdleHours = 24 } = {}) {
  const clock = { now: new Date('2026-12-17T15:00:00Z') };
  const store = createInMemoryChatStore({ now: () => clock.now });
  const model = createScriptedLanguageModel(script);
  const logger = createFakeLogger();
  const pendingQuestions = [];
  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts: async () => [drill],
    pendingQuestionRepository: {
      async create(question) {
        pendingQuestions.push(question);
        return { id: pendingQuestions.length, ...question };
      },
    },
  });
  const handle = createHandleIncomingMessage({
    ...store.repositories,
    runInTransaction: store.runInTransaction,
    runAgent: createRunAgent({ languageModel: model, toolRegistry, maxToolRounds: 3, logger }),
    toolRegistry,
    queue: createKeyedQueue(),
    contextWindowMessages,
    conversationIdleHours,
    logger,
    clock: () => clock.now,
    systemPrompt: SYSTEM_PROMPT,
  });
  return { clock, store, model, logger, pendingQuestions, handle };
}

let sequence = 0;
function incoming(text, overrides = {}) {
  sequence += 1;
  return {
    channel: 'messenger',
    externalUserId: 'psid-1',
    text,
    externalMessageId: `mid-${sequence}`,
    event: 'message',
    ...overrides,
  };
}

const lastUserMessage = (request) => request.messages.at(-1);
const sessionContextOf = (request) => request.messages.at(-2);

describe('createHandleIncomingMessage: saludo de primer contacto', () => {
  it.each(['hola', 'Buenos días!!', 'holaa 👋'])(
    'a un cliente nuevo que solo saluda (%j) le responde el saludo sin llamar al modelo',
    async (text) => {
      const { handle, model, store } = setup();

      const result = await handle(incoming(text));

      expect(result).toEqual({
        conversationId: expect.any(Number),
        replies: [FIRST_CONTACT_GREETING],
        duplicate: false,
        agent: null,
      });
      expect(model.requests).toHaveLength(0);
      expect(store.messages.map(({ role, content }) => [role, content])).toEqual([
        ['user', text],
        ['assistant', FIRST_CONTACT_GREETING],
      ]);
    },
  );

  it('ante el evento get_started de un cliente nuevo responde el saludo sin mensaje de usuario', async () => {
    const { handle, model, store } = setup();

    const result = await handle(incoming('', { event: 'get_started', externalMessageId: null }));

    expect(result.replies).toEqual([FIRST_CONTACT_GREETING]);
    expect(model.requests).toHaveLength(0);
    expect(store.messages.map((message) => message.role)).toEqual(['assistant']);
  });

  it('a un cliente nuevo con una consulta le envía el saludo y luego la respuesta del agente', async () => {
    const { handle, model } = setup([textResponse('No atendemos los domingos.')]);

    const result = await handle(incoming('Hola, ¿abren el domingo?'));

    expect(result.replies).toEqual([FIRST_CONTACT_GREETING, 'No atendemos los domingos.']);
    expect(model.requests).toHaveLength(1);
    expect(sessionContextOf(model.requests[0]).content).toContain(
      'Ya se envió al cliente el saludo de bienvenida',
    );
  });

  it('a un cliente recurrente que saluda no le repite el saludo de primer contacto', async () => {
    const { handle, model } = setup([textResponse('¡Hola de nuevo! ¿Qué necesitas?')]);
    await handle(incoming('hola'));

    const result = await handle(incoming('hola'));

    expect(result.replies).toEqual(['¡Hola de nuevo! ¿Qué necesitas?']);
    expect(model.requests).toHaveLength(1);
    expect(sessionContextOf(model.requests[0]).content).not.toContain('saludo de bienvenida');
  });

  it('ante get_started de un cliente recurrente responde un saludo distinto sin llamar al modelo', async () => {
    const { handle, model } = setup();
    await handle(incoming('hola'));

    const result = await handle(incoming('', { event: 'get_started', externalMessageId: null }));

    expect(result.replies).toEqual([RETURNING_GREETING]);
    expect(model.requests).toHaveLength(0);
  });
});

describe('createHandleIncomingMessage: deduplicación y conversaciones', () => {
  it('ignora un mensaje repetido sin llamar al modelo ni guardar nada', async () => {
    const { handle, model, store } = setup([textResponse('Respuesta')]);
    const message = incoming('¿Tienen cemento?');
    await handle(incoming('hola'));
    await handle(message);
    const saved = store.messages.length;

    const retry = await handle(message);

    expect(retry).toEqual({ conversationId: null, replies: [], duplicate: true, agent: null });
    expect(model.requests).toHaveLength(1);
    expect(store.messages).toHaveLength(saved);
  });

  it('reutiliza la conversación activa dentro del tiempo de inactividad', async () => {
    const { handle, clock } = setup([textResponse('Uno'), textResponse('Dos')]);
    const first = await handle(incoming('hola'));
    clock.now = new Date(clock.now.getTime() + 23 * HOUR_MS);

    const second = await handle(incoming('¿Tienen cemento?'));

    expect(second.conversationId).toBe(first.conversationId);
  });

  it('cierra la conversación inactiva y abre una nueva con su propio contexto', async () => {
    const { handle, clock, store, model } = setup([textResponse('Respuesta')]);
    const first = await handle(incoming('hola'));
    clock.now = new Date(clock.now.getTime() + 25 * HOUR_MS);

    const second = await handle(incoming('¿Tienen cemento?'));

    expect(second.conversationId).not.toBe(first.conversationId);
    expect(store.conversations.find((c) => c.id === first.conversationId).status).toBe('closed');
    expect(model.requests[0].messages.filter((m) => m.role !== 'developer')).toEqual([
      { role: 'user', content: '¿Tienen cemento?' },
    ]);
  });
});

describe('createHandleIncomingMessage: contexto del modelo', () => {
  it('envía la ventana reciente, el contexto de sesión y al final el mensaje actual', async () => {
    const { handle, model } = setup([textResponse('R1'), textResponse('R2'), textResponse('R3')], {
      contextWindowMessages: 4,
    });
    await handle(incoming('hola'));
    await handle(incoming('pregunta 1'));
    await handle(incoming('pregunta 2'));

    await handle(incoming('pregunta 3'));

    const request = model.requests.at(-1);
    expect(request.instructions).toBe(SYSTEM_PROMPT);
    expect(request.cacheKey).toMatch(/^customer:\d+$/);
    expect(request.messages).toEqual([
      { role: 'assistant', phase: 'final_answer', content: 'R1' },
      { role: 'user', content: 'pregunta 2' },
      { role: 'assistant', phase: 'final_answer', content: 'R2' },
      { role: 'developer', content: expect.stringContaining('# Contexto de la sesión') },
      { role: 'user', content: 'pregunta 3' },
    ]);
    expect(sessionContextOf(request).content).toContain('Fecha y hora actual en Lima');
  });

  it('pasa a las herramientas el cliente y la conversación del mensaje', async () => {
    const { handle, pendingQuestions, store } = setup([
      textResponse('Hola'),
      toolCallsResponse([
        toolCall('register_pending_question', { question: '¿Tienen estacionamiento?' }),
      ]),
      textResponse('Por ahora no cuento con la información que solicitas.'),
    ]);
    await handle(incoming('hola'));
    await handle(incoming('Buenas'));

    const result = await handle(incoming('¿Tienen estacionamiento?'));

    expect(pendingQuestions).toEqual([
      {
        customerId: store.customers[0].id,
        conversationId: result.conversationId,
        question: '¿Tienen estacionamiento?',
      },
    ]);
  });
});

describe('createHandleIncomingMessage: persistencia', () => {
  it('guarda una fila de herramienta por llamada, luego la respuesta, y actualiza la actividad', async () => {
    const { handle, store, clock } = setup([
      toolCallsResponse([toolCall('search_products', { query: 'taladro' }, 'call_t')]),
      textResponse('El taladro cuesta S/ 189.00.'),
    ]);
    await handle(incoming('hola'));
    clock.now = new Date(clock.now.getTime() + 60_000);

    const result = await handle(incoming('¿Tienen taladros?'));

    const turn = store.messages.slice(2);
    expect(
      turn.map(({ role, toolName, toolCallId, content }) => [role, toolName, toolCallId, content]),
    ).toEqual([
      ['user', null, null, '¿Tienen taladros?'],
      ['tool', 'search_products', 'call_t', null],
      ['assistant', null, null, 'El taladro cuesta S/ 189.00.'],
    ]);
    expect(turn[1].payload).toEqual({
      arguments: { query: 'taladro' },
      result: {
        found: true,
        products: [
          {
            id: 6,
            name: 'Taladro Percutor',
            unit: 'unidad',
            price: 'S/ 189.00',
            stock: 3,
            available: true,
          },
        ],
      },
      durationMs: expect.any(Number),
    });
    const conversation = store.conversations.find((c) => c.id === result.conversationId);
    expect(conversation.lastMessageAt).toEqual(clock.now);
    expect(result.agent).toMatchObject({ status: 'completed', usage: { modelCalls: 2 } });
  });

  it('si el modelo falla responde y guarda un mensaje de contingencia', async () => {
    const { handle, store } = setup([
      new ExternalServiceError('caído', { code: 'OPENAI_UNAVAILABLE' }),
    ]);
    await handle(incoming('hola'));

    const result = await handle(incoming('¿Tienen cemento?'));

    expect(result.replies).toEqual([MODEL_UNAVAILABLE_REPLY]);
    expect(store.messages.slice(-2).map(({ role, content }) => [role, content])).toEqual([
      ['user', '¿Tienen cemento?'],
      ['assistant', MODEL_UNAVAILABLE_REPLY],
    ]);
  });
});

describe('createHandleIncomingMessage: cola por cliente', () => {
  it('procesa en orden los mensajes rápidos de un mismo cliente', async () => {
    const { handle, model } = setup([textResponse('R1'), textResponse('R2')]);
    await handle(incoming('hola'));

    const [first, second] = await Promise.all([
      handle(incoming('mensaje 1')),
      handle(incoming('mensaje 2')),
    ]);

    expect(first.replies).toEqual(['R1']);
    expect(second.replies).toEqual(['R2']);
    expect(lastUserMessage(model.requests[1]).content).toBe('mensaje 2');
    expect(model.requests[1].messages).toContainEqual({
      role: 'assistant',
      phase: 'final_answer',
      content: 'R1',
    });
  });
});

describe('createHandleIncomingMessage: validación', () => {
  it.each([
    ['un mensaje sin texto', { text: '   ' }],
    ['un canal vacío', { channel: '' }],
    ['un evento desconocido', { event: 'postback' }],
  ])('rechaza %s', async (_, overrides) => {
    const { handle } = setup();

    await expect(handle(incoming('hola', overrides))).rejects.toBeInstanceOf(ValidationError);
  });
});
