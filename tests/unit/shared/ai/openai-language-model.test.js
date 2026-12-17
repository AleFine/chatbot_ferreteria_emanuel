import { AuthenticationError, InternalServerError, RateLimitError } from 'openai';
import { describe, expect, it, vi } from 'vitest';
import { createOpenAIClientProvider } from '../../../../src/shared/ai/openai-client.js';
import { createOpenAILanguageModel } from '../../../../src/shared/ai/openai-language-model.js';
import { AppError, ExternalServiceError } from '../../../../src/shared/errors/index.js';

const TOOL = {
  name: 'search_products',
  description: 'Busca productos',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
    additionalProperties: false,
  },
};

const USAGE = {
  input_tokens: 1200,
  input_tokens_details: { cached_tokens: 1024, cache_write_tokens: 0 },
  output_tokens: 80,
  output_tokens_details: { reasoning_tokens: 30 },
  total_tokens: 1280,
};

function apiResponse(output, overrides = {}) {
  return {
    id: 'resp_1',
    status: 'completed',
    output,
    output_text: output
      .filter((item) => item.type === 'message')
      .flatMap((item) => item.content.map((part) => part.text))
      .join(''),
    usage: USAGE,
    ...overrides,
  };
}

const reasoningItem = {
  type: 'reasoning',
  id: 'rs_1',
  summary: [],
  encrypted_content: 'contenido-cifrado',
};

const functionCallItem = {
  type: 'function_call',
  id: 'fc_1',
  call_id: 'call_1',
  name: 'search_products',
  arguments: '{"query":"taladro"}',
  status: 'completed',
};

function message(text, phase) {
  return {
    type: 'message',
    id: `msg_${text.length}`,
    role: 'assistant',
    status: 'completed',
    ...(phase && { phase }),
    content: [{ type: 'output_text', text, annotations: [] }],
  };
}

function createFakeClient(...responses) {
  const create = vi.fn();
  for (const response of responses) {
    if (response instanceof Error) create.mockRejectedValueOnce(response);
    else create.mockResolvedValueOnce(response);
  }
  return { responses: { create } };
}

function buildModel(client, options = {}) {
  return createOpenAILanguageModel({
    getClient: () => client,
    model: 'gpt-6-luna',
    reasoningEffort: 'low',
    maxOutputTokens: 2048,
    ...options,
  });
}

const baseRequest = {
  instructions: 'Eres el asistente de la ferretería.',
  messages: [
    { role: 'user', content: 'Hola' },
    { role: 'assistant', phase: 'final_answer', content: '¿En qué te ayudo?' },
    { role: 'developer', content: '# Contexto de la sesión' },
    { role: 'user', content: '¿Tienen taladros?' },
  ],
  tools: [TOOL],
  steps: [],
  cacheKey: 'customer:7',
};

describe('createOpenAILanguageModel', () => {
  it('envía una solicitud sin estado con herramientas estrictas y razonamiento', async () => {
    const client = createFakeClient(apiResponse([message('Sí, tenemos.')]));

    await buildModel(client).generate(baseRequest);

    const [request] = client.responses.create.mock.calls[0];
    expect(request).toEqual({
      model: 'gpt-6-luna',
      instructions: 'Eres el asistente de la ferretería.',
      input: [
        { type: 'message', role: 'user', content: 'Hola' },
        { type: 'message', role: 'assistant', phase: 'final_answer', content: '¿En qué te ayudo?' },
        { type: 'message', role: 'developer', content: '# Contexto de la sesión' },
        { type: 'message', role: 'user', content: '¿Tienen taladros?' },
      ],
      tools: [{ type: 'function', ...TOOL, strict: true }],
      tool_choice: 'auto',
      parallel_tool_calls: true,
      reasoning: { effort: 'low' },
      text: { verbosity: 'low' },
      max_output_tokens: 2048,
      store: false,
      include: ['reasoning.encrypted_content'],
      prompt_cache_key: 'customer:7',
    });
    expect(request).not.toHaveProperty('temperature');
  });

  it('omite las opciones de herramientas y la clave de caché cuando no se usan', async () => {
    const client = createFakeClient(apiResponse([message('Hola')]));

    await buildModel(client).generate({ ...baseRequest, tools: [], cacheKey: undefined });

    const [request] = client.responses.create.mock.calls[0];
    expect(request).not.toHaveProperty('tools');
    expect(request).not.toHaveProperty('parallel_tool_calls');
    expect(request).not.toHaveProperty('prompt_cache_key');
  });

  it('devuelve las llamadas a herramientas, los items para reenviar y el uso de tokens', async () => {
    const client = createFakeClient(apiResponse([reasoningItem, functionCallItem]));

    const result = await buildModel(client).generate(baseRequest);

    expect(result.text).toBe('');
    expect(result.toolCalls).toEqual([
      { callId: 'call_1', name: 'search_products', arguments: '{"query":"taladro"}' },
    ]);
    expect(result.output).toEqual([reasoningItem, functionCallItem]);
    expect(result.usage).toEqual({
      inputTokens: 1200,
      cachedInputTokens: 1024,
      outputTokens: 80,
      reasoningTokens: 30,
      totalTokens: 1280,
    });
  });

  it('reenvía todos los items de la ronda anterior seguidos de los resultados de sus llamadas', async () => {
    const client = createFakeClient(
      apiResponse([reasoningItem, functionCallItem]),
      apiResponse([message('El taladro cuesta S/ 189.00.')]),
    );
    const model = buildModel(client);

    const first = await model.generate(baseRequest);
    await model.generate({
      ...baseRequest,
      steps: [
        { output: first.output, toolResults: [{ callId: 'call_1', output: '{"found":true}' }] },
      ],
    });

    const [secondRequest] = client.responses.create.mock.calls[1];
    expect(secondRequest.input.slice(baseRequest.messages.length)).toEqual([
      reasoningItem,
      functionCallItem,
      { type: 'function_call_output', call_id: 'call_1', output: '{"found":true}' },
    ]);
  });

  it('usa como texto la respuesta final e ignora los mensajes de fase commentary', async () => {
    const client = createFakeClient(
      apiResponse([
        message('Voy a revisar el catálogo.', 'commentary'),
        message('Listo.', 'final_answer'),
      ]),
    );

    const result = await buildModel(client).generate(baseRequest);

    expect(result.text).toBe('Listo.');
  });

  it('informa el estado incompleto y su motivo', async () => {
    const client = createFakeClient(
      apiResponse([reasoningItem], {
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
      }),
    );

    const result = await buildModel(client).generate(baseRequest);

    expect(result).toMatchObject({
      text: '',
      toolCalls: [],
      status: 'incomplete',
      incompleteReason: 'max_output_tokens',
    });
  });

  it.each([
    [
      () => new RateLimitError(429, { message: 'límite' }, 'límite', new Headers()),
      'OPENAI_RATE_LIMITED',
    ],
    [
      () => new InternalServerError(500, { message: 'caído' }, 'caído', new Headers()),
      'OPENAI_UNAVAILABLE',
    ],
    [
      () => new AuthenticationError(401, { message: 'sk-proj-x' }, 'sk-proj-x', new Headers()),
      'OPENAI_AUTH_FAILED',
    ],
  ])('traduce los errores del SDK (%#) a ExternalServiceError', async (createError, code) => {
    const client = createFakeClient(createError());

    const promise = buildModel(client).generate(baseRequest);

    await expect(promise).rejects.toBeInstanceOf(ExternalServiceError);
    await expect(promise).rejects.toMatchObject({ code });
  });

  it('falla con un mensaje claro sin OPENAI_API_KEY', async () => {
    const model = createOpenAILanguageModel({
      getClient: createOpenAIClientProvider({ timeoutMs: 1000, maxRetries: 0 }),
      model: 'gpt-6-luna',
      reasoningEffort: 'low',
      maxOutputTokens: 2048,
    });

    const promise = model.generate(baseRequest);

    await expect(promise).rejects.toBeInstanceOf(AppError);
    await expect(promise).rejects.toThrow(/OPENAI_API_KEY/);
  });
});
