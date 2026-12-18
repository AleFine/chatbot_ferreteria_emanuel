import { describe, expect, it } from 'vitest';
import {
  createManualClock,
  EVAL_CHANNEL,
  runScenario,
} from '../../../../scripts/lib/eval/scenario-runner.js';
import { createHandleIncomingMessage } from '../../../../src/modules/assistant/application/handle-incoming-message.js';
import { createRunAgent } from '../../../../src/modules/assistant/application/run-agent.js';
import { FIRST_CONTACT_GREETING } from '../../../../src/modules/assistant/domain/replies.js';
import { createAssistantToolRegistry } from '../../../../src/modules/assistant/tools/index.js';
import { createKeyedQueue } from '../../../../src/shared/concurrency/keyed-queue.js';
import { createFakeLogger } from '../../helpers/fake-logger.js';
import { createInMemoryChatStore } from '../../helpers/in-memory-chat-store.js';
import {
  createScriptedLanguageModel,
  textResponse,
  toolCall,
  toolCallsResponse,
} from '../../helpers/scripted-language-model.js';

const DEFAULT_AT = '2026-12-16T10:30:00-05:00';
const SUNDAY_AT = '2026-12-20T11:00:00-05:00';

const brush = {
  id: 5,
  name: 'Brocha de 2"',
  unit: 'unidad',
  price: 'S/ 8.50',
  priceCents: 850,
  stock: 5,
  inStock: true,
};

function setup(script) {
  const clock = createManualClock(DEFAULT_AT);
  const store = createInMemoryChatStore({ now: clock.now });
  const model = createScriptedLanguageModel(script);
  const logger = createFakeLogger();
  const toolRegistry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts: async () => [brush],
    listCatalog: async () => [brush],
    pendingQuestionRepository: { create: async () => ({ id: 1 }) },
  });
  const handleIncomingMessage = createHandleIncomingMessage({
    ...store.repositories,
    runInTransaction: store.runInTransaction,
    runAgent: createRunAgent({ languageModel: model, toolRegistry, maxToolRounds: 3, logger }),
    toolRegistry,
    queue: createKeyedQueue(),
    contextWindowMessages: 20,
    conversationIdleHours: 24,
    logger,
    clock: clock.now,
    systemPrompt: 'Instrucciones',
  });
  const effectsRequests = [];
  const deps = {
    handleIncomingMessage,
    clock,
    externalUserId: 'eval-1',
    defaultAt: DEFAULT_AT,
    systemPrompt: 'Instrucciones',
    summarizeTool: toolRegistry.summarize,
    readEffects: async (request) => {
      effectsRequests.push(request);
      return {
        orders: [],
        stock: { BRO: 5 },
        initialStock: { BRO: 5 },
        pendingQuestions: [],
      };
    },
  };
  return { model, store, deps, effectsRequests };
}

const priceScenario = {
  id: 'product-price',
  title: 'Precio de un producto',
  category: 'products',
  turns: [
    {
      user: '¿cuánto cuesta la brocha?',
      expect: {
        tools: ['search_products'],
        forbiddenTools: ['create_order'],
        args: [
          {
            tool: 'search_products',
            label: 'la consulta menciona «brocha»',
            test: (args) => /brocha/i.test(args.query),
          },
        ],
        reply: { greeting: true, includes: ['S/ 8.50'] },
      },
    },
    {
      user: 'Gracias, eso era todo',
      expect: { noTools: true },
    },
  ],
  effects: { orders: { count: 0 }, stock: {} },
};

describe('runScenario', () => {
  it('conversa con el modelo guionizado, evalúa cada turno y luego los efectos', async () => {
    const { deps, effectsRequests } = setup([
      toolCallsResponse([toolCall('search_products', { query: 'brocha' })], {
        inputTokens: 100,
        cachedInputTokens: 20,
        outputTokens: 10,
      }),
      textResponse('La brocha cuesta S/ 8.50 por unidad.', { inputTokens: 120, outputTokens: 15 }),
      textResponse('¡Con gusto! Aquí estoy si necesitas algo más.', { inputTokens: 90 }),
    ]);

    const result = await runScenario(priceScenario, {
      ...deps,
      embeddingUsage: (() => {
        let calls = 0;
        return () => ({ calls: (calls += 1), inputTokens: calls * 4 });
      })(),
    });

    expect(result.passed).toBe(true);
    expect(result.turns).toHaveLength(2);
    expect(result.turns[0]).toMatchObject({
      index: 1,
      at: '2026-12-16T15:30:00.000Z',
      user: '¿cuánto cuesta la brocha?',
      replies: [FIRST_CONTACT_GREETING, 'La brocha cuesta S/ 8.50 por unidad.'],
      modelCalled: true,
      status: 'completed',
      expected: { required: ['search_products'], forbidden: ['create_order'], none: false },
      tools: [
        {
          name: 'search_products',
          arguments: { query: 'brocha' },
          summary: expect.stringContaining('search_products: "brocha" → #5'),
        },
      ],
      passed: true,
    });
    expect(result.turns[1].expected).toEqual({ required: [], forbidden: [], none: true });
    expect(effectsRequests).toEqual([{ channel: EVAL_CHANNEL, externalUserId: 'eval-1' }]);
    expect(result.effects.map((assertion) => assertion.label)).toEqual([
      'no se registra ningún pedido',
      'stock sin cambios',
    ]);
    expect(result.usage).toMatchObject({
      modelCalls: 3,
      inputTokens: 310,
      cachedInputTokens: 20,
      outputTokens: 25,
      embeddingCalls: 1,
      embeddingTokens: 4,
    });
  });

  it('reporta como fallidos el Markdown, la herramienta faltante y la prohibida', async () => {
    const { deps } = setup([
      toolCallsResponse([toolCall('list_catalog', {})]),
      textResponse('**Brocha**: S/ 8.50'),
      toolCallsResponse([toolCall('search_products', { query: 'otra' })]),
      textResponse('Hasta luego.'),
    ]);

    const result = await runScenario(priceScenario, deps);

    expect(result.passed).toBe(false);
    const failed = result.turns.map((turn) =>
      turn.assertions.filter((a) => !a.pass).map((a) => a.label),
    );
    expect(failed).toEqual([
      ['usa search_products', 'search_products: la consulta menciona «brocha»', 'sin Markdown'],
      ['no usa herramientas'],
    ]);
  });

  it('fija la hora del escenario y la de cada turno en el reloj', async () => {
    const { deps, model } = setup([
      textResponse('Hoy domingo estamos cerrados.'),
      textResponse('El lunes abrimos a las 8:00 a. m.'),
    ]);
    const scenario = {
      id: 'closed',
      title: 'Tienda cerrada',
      category: 'orders',
      at: SUNDAY_AT,
      turns: [
        { user: '¿Están abiertos?' },
        { user: '¿Y mañana?', at: '2026-12-21T07:00:00-05:00' },
      ],
    };

    const result = await runScenario(scenario, deps);

    expect(result.turns.map((turn) => turn.at)).toEqual([
      '2026-12-20T16:00:00.000Z',
      '2026-12-21T12:00:00.000Z',
    ]);
    const sessionContexts = model.requests.map((request) => request.messages.at(-2).content);
    expect(sessionContexts[0]).toContain('domingo, 20 de diciembre de 2026, 11:00 a. m.');
    expect(sessionContexts[0]).toContain('Estado de la tienda: cerrada');
    expect(sessionContexts[1]).toContain('lunes, 21 de diciembre de 2026, 7:00 a. m.');
  });

  it('registra el error de un turno y continúa con los siguientes', async () => {
    const { deps } = setup([textResponse('Hola de nuevo.')]);
    let calls = 0;
    const failing = async (input) => {
      calls += 1;
      if (calls === 1) throw new Error('MySQL no responde');
      return deps.handleIncomingMessage(input);
    };

    const result = await runScenario(
      { id: 'error', title: 'Error', category: 'greeting', turns: [{ user: 'a' }, { user: 'b' }] },
      { ...deps, handleIncomingMessage: failing },
    );

    expect(result.turns[0]).toMatchObject({
      replies: [],
      error: 'MySQL no responde',
      passed: false,
    });
    expect(result.turns[1].replies).toEqual([FIRST_CONTACT_GREETING, 'Hola de nuevo.']);
  });
});
