import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
  AGENT_STATUS,
  createRunAgent,
} from '../../../../src/modules/assistant/application/run-agent.js';
import {
  MODEL_UNAVAILABLE_REPLY,
  TOOL_LIMIT_REPLY,
} from '../../../../src/modules/assistant/domain/replies.js';
import { createToolRegistry } from '../../../../src/modules/assistant/tools/tool-registry.js';
import { ExternalServiceError } from '../../../../src/shared/errors/index.js';
import { createFakeLogger } from '../../helpers/fake-logger.js';
import {
  createScriptedLanguageModel,
  textResponse,
  toolCall,
  toolCallsResponse,
} from '../../helpers/scripted-language-model.js';

function queryTool(name, execute) {
  return {
    name,
    description: `Herramienta ${name}`,
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({ query: z.string().min(1) }),
    execute,
  };
}

const deferred = () => {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

function setup(script, { tools, maxToolRounds = 3 } = {}) {
  const calls = [];
  const registry = createToolRegistry(
    tools ?? [
      queryTool('search_products', async ({ query }, context) => {
        calls.push({ tool: 'search_products', query, context });
        return { found: true, products: [{ id: 6, name: 'Taladro', price: 'S/ 189.00' }] };
      }),
      queryTool('search_knowledge_base', async ({ query }) => {
        calls.push({ tool: 'search_knowledge_base', query });
        return { found: true, results: [{ question: '¿Abren?', answer: 'No.' }] };
      }),
    ],
  );
  const model = createScriptedLanguageModel(script);
  const logger = createFakeLogger();
  const runAgent = createRunAgent({
    languageModel: model,
    toolRegistry: registry,
    maxToolRounds,
    logger,
  });
  return { calls, model, logger, registry, runAgent };
}

const turn = {
  instructions: 'Instrucciones',
  messages: [{ role: 'user', content: '¿Tienen taladros?' }],
  context: { customerId: 1, conversationId: 10 },
  cacheKey: 'customer:1',
};

describe('createRunAgent', () => {
  it('responde directamente sin herramientas cuando el modelo no las pide', async () => {
    const { model, runAgent, registry } = setup([textResponse('¡Hola! ¿En qué te ayudo?')]);

    const result = await runAgent(turn);

    expect(result).toMatchObject({
      text: '¡Hola! ¿En qué te ayudo?',
      status: AGENT_STATUS.completed,
      trace: [],
    });
    expect(model.requests).toHaveLength(1);
    expect(model.requests[0]).toMatchObject({
      instructions: 'Instrucciones',
      messages: turn.messages,
      tools: registry.definitions,
      steps: [],
      cacheKey: 'customer:1',
    });
  });

  it('ejecuta una herramienta y le devuelve el resultado al modelo en la siguiente ronda', async () => {
    const call = toolCall('search_products', { query: 'taladro' }, 'call_a');
    const first = toolCallsResponse([call], { inputTokens: 100, outputTokens: 10 });
    const { calls, model, runAgent } = setup([
      first,
      textResponse('El taladro cuesta S/ 189.00.', {
        inputTokens: 150,
        cachedInputTokens: 90,
        outputTokens: 20,
      }),
    ]);

    const result = await runAgent(turn);

    expect(calls).toEqual([{ tool: 'search_products', query: 'taladro', context: turn.context }]);
    expect(model.requests[1].steps).toEqual([
      {
        output: first.output,
        toolResults: [
          {
            callId: 'call_a',
            output: JSON.stringify({
              found: true,
              products: [{ id: 6, name: 'Taladro', price: 'S/ 189.00' }],
            }),
          },
        ],
      },
    ]);
    expect(result.text).toBe('El taladro cuesta S/ 189.00.');
    expect(result.trace).toEqual([
      {
        callId: 'call_a',
        name: 'search_products',
        arguments: { query: 'taladro' },
        result: { found: true, products: [{ id: 6, name: 'Taladro', price: 'S/ 189.00' }] },
        durationMs: expect.any(Number),
      },
    ]);
    expect(result.usage).toEqual({
      modelCalls: 2,
      inputTokens: 250,
      cachedInputTokens: 90,
      outputTokens: 30,
      reasoningTokens: 0,
      totalTokens: 0,
    });
  });

  it('ejecuta en paralelo las llamadas de una misma respuesta y conserva su orden', async () => {
    const releaseFirst = deferred();
    const started = [];
    const tools = [
      queryTool('search_products', async ({ query }) => {
        started.push(query);
        if (query === 'cemento') await releaseFirst.promise;
        return { found: true, query };
      }),
    ];
    const { runAgent, model } = setup(
      [
        toolCallsResponse([
          toolCall('search_products', { query: 'cemento' }, 'call_1'),
          toolCall('search_products', { query: 'clavos' }, 'call_2'),
        ]),
        textResponse('Ambos disponibles.'),
      ],
      { tools },
    );

    const pending = runAgent(turn);
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toEqual(['cemento', 'clavos']);
    releaseFirst.resolve();
    const result = await pending;

    expect(result.trace.map((entry) => entry.callId)).toEqual(['call_1', 'call_2']);
    expect(model.requests[1].steps[0].toolResults.map((r) => r.callId)).toEqual([
      'call_1',
      'call_2',
    ]);
  });

  it('devuelve al modelo los argumentos inválidos como dato y lo registra en el log', async () => {
    const { calls, model, logger, runAgent } = setup([
      toolCallsResponse([toolCall('search_products', { query: '' }, 'call_bad')]),
      textResponse('¿Qué producto buscas?'),
    ]);

    const result = await runAgent(turn);

    expect(calls).toEqual([]);
    const [toolResult] = model.requests[1].steps[0].toolResults;
    expect(JSON.parse(toolResult.output)).toEqual({
      error: { code: 'INVALID_ARGUMENTS', message: expect.stringContaining('query') },
    });
    expect(result.status).toBe(AGENT_STATUS.completed);
    expect(result.trace[0]).toMatchObject({ error: { code: 'INVALID_ARGUMENTS' } });
    expect(result.trace[0]).not.toHaveProperty('result');
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('devuelve como dato el error de una herramienta que lanza y sigue con el turno', async () => {
    const failure = new ExternalServiceError('Qdrant no responde');
    const tools = [
      queryTool('search_knowledge_base', async () => {
        throw failure;
      }),
    ];
    const { model, logger, runAgent } = setup(
      [
        toolCallsResponse([toolCall('search_knowledge_base', { query: 'horario' }, 'call_x')]),
        textResponse('Disculpa, no pude consultar el horario.'),
      ],
      { tools },
    );

    const result = await runAgent(turn);

    const [toolResult] = model.requests[1].steps[0].toolResults;
    expect(JSON.parse(toolResult.output)).toEqual({
      error: { code: 'TOOL_FAILED', message: 'No se pudo completar la consulta en este momento' },
    });
    expect(toolResult.output).not.toContain('Qdrant');
    expect(result.text).toBe('Disculpa, no pude consultar el horario.');
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'search_knowledge_base', err: failure }),
      expect.any(String),
    );
  });

  it('registra en el log las llamadas a herramientas sin nombre, celular ni dirección', async () => {
    const orderTool = {
      name: 'create_order',
      description: 'Registra un pedido',
      parameters: {
        type: 'object',
        properties: {
          customer_name: { type: 'string' },
          phone: { type: 'string' },
          address: { type: 'string' },
        },
        required: ['customer_name', 'phone', 'address'],
        additionalProperties: false,
      },
      argsSchema: z.strictObject({
        customer_name: z.string(),
        phone: z.string().regex(/^9\d{8}$/),
        address: z.string(),
      }),
      execute: async () => ({ registered: true, orderCode: 'FE-ABC234' }),
    };
    const personal = { customer_name: 'Juan Pérez', address: 'Av. Los Olivos 123' };
    const { model, logger, runAgent } = setup(
      [
        toolCallsResponse([
          toolCall('create_order', { ...personal, phone: '987654321' }, 'call_ok'),
          toolCall('create_order', { ...personal, phone: '12345' }, 'call_bad'),
          toolCall('create_order', '{"phone":"987654321"', 'call_raw'),
        ]),
        textResponse('Listo.'),
      ],
      { tools: [orderTool] },
    );

    const result = await runAgent(turn);

    expect(logger.debug).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'create_order',
        callId: 'call_ok',
        arguments: { customer_name: '[REDACTED]', phone: '[REDACTED]', address: '[REDACTED]' },
      }),
      expect.any(String),
    );
    expect(logger.warn).toHaveBeenCalledTimes(2);
    const logged = JSON.stringify([logger.debug.mock.calls, logger.warn.mock.calls]);
    expect(logged).not.toMatch(/Juan|Olivos|987654321|12345/);
    expect(result.trace[0].arguments).toEqual({ ...personal, phone: '987654321' });
    expect(model.requests[1].steps[0].toolResults).toHaveLength(3);
  });

  it('informa al modelo cuando pide una herramienta que no existe', async () => {
    const { model, runAgent } = setup([
      toolCallsResponse([toolCall('cancel_order', { items: [] }, 'call_o')]),
      textResponse('Por ahora no puedo registrar pedidos.'),
    ]);

    await runAgent(turn);

    const [toolResult] = model.requests[1].steps[0].toolResults;
    expect(JSON.parse(toolResult.output).error.code).toBe('UNKNOWN_TOOL');
  });

  it('responde con un mensaje de contingencia al superar el tope de rondas', async () => {
    const loop = () => toolCallsResponse([toolCall('search_products', { query: 'taladro' })]);
    const { model, logger, runAgent } = setup([loop(), loop(), loop()], { maxToolRounds: 2 });

    const result = await runAgent(turn);

    expect(result.status).toBe(AGENT_STATUS.toolRoundsExceeded);
    expect(result.text).toBe(TOOL_LIMIT_REPLY);
    expect(model.requests).toHaveLength(3);
    expect(result.trace).toHaveLength(2);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('responde con un mensaje de contingencia si el modelo falla, conservando la traza previa', async () => {
    const { logger, runAgent } = setup([
      toolCallsResponse([toolCall('search_products', { query: 'taladro' })]),
      new ExternalServiceError('OpenAI no respondió', { code: 'OPENAI_TIMEOUT' }),
    ]);

    const result = await runAgent(turn);

    expect(result.status).toBe(AGENT_STATUS.modelError);
    expect(result.text).toBe(MODEL_UNAVAILABLE_REPLY);
    expect(result.trace).toHaveLength(1);
    expect(result.usage.modelCalls).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.objectContaining({ code: 'OPENAI_TIMEOUT' }) }),
      expect.any(String),
    );
  });

  it('responde con un mensaje de contingencia si el modelo no devuelve texto', async () => {
    const { runAgent } = setup([
      { ...textResponse(''), status: 'incomplete', incompleteReason: 'max_output_tokens' },
    ]);

    const result = await runAgent(turn);

    expect(result.status).toBe(AGENT_STATUS.emptyResponse);
    expect(result.text).toBe(MODEL_UNAVAILABLE_REPLY);
  });
});
