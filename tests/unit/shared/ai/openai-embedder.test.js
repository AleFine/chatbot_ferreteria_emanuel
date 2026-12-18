import { RateLimitError } from 'openai';
import { describe, expect, it, vi } from 'vitest';
import { createOpenAIClientProvider } from '../../../../src/shared/ai/openai-client.js';
import {
  createOpenAIEmbedder,
  splitIntoBatches,
} from '../../../../src/shared/ai/openai-embedder.js';
import { AppError, ExternalServiceError } from '../../../../src/shared/errors/index.js';

const DIMENSIONS = 3;

function vectorFor(text) {
  return [text.length, 1, 0];
}

// Cliente falso que responde los embeddings en orden inverso, como permite la API.
function createFakeClient(respond) {
  const create = vi.fn(
    respond ??
      (async ({ input }) => ({
        data: input.map((text, index) => ({ index, embedding: vectorFor(text) })).reverse(),
      })),
  );
  return { embeddings: { create } };
}

function buildEmbedder(client, options = {}) {
  return createOpenAIEmbedder({
    getClient: () => client,
    model: 'text-embedding-3-small',
    dimensions: DIMENSIONS,
    ...options,
  });
}

describe('splitIntoBatches', () => {
  it('respeta el máximo de textos por lote', () => {
    expect(splitIntoBatches(['a', 'b', 'c', 'd', 'e'], { maxSize: 2 })).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e'],
    ]);
  });

  it('respeta el máximo de caracteres y deja solo un texto que lo excede', () => {
    expect(splitIntoBatches(['aaa', 'bb', 'cccccc', 'd'], { maxChars: 5 })).toEqual([
      ['aaa', 'bb'],
      ['cccccc'],
      ['d'],
    ]);
  });
});

describe('createOpenAIEmbedder', () => {
  it('expone el modelo y la dimensión configurados', () => {
    const embedder = buildEmbedder(createFakeClient());

    expect(embedder.model).toBe('text-embedding-3-small');
    expect(embedder.dimensions).toBe(DIMENSIONS);
  });

  it('envía modelo, textos y dimensión, y devuelve los vectores en el orden de entrada', async () => {
    const client = createFakeClient();

    const vectors = await buildEmbedder(client).embed(['hola', 'cemento']);

    expect(client.embeddings.create).toHaveBeenCalledWith({
      model: 'text-embedding-3-small',
      input: ['hola', 'cemento'],
      dimensions: DIMENSIONS,
    });
    expect(vectors).toEqual([vectorFor('hola'), vectorFor('cemento')]);
  });

  it('parte los textos en lotes y conserva el orden global', async () => {
    const client = createFakeClient();
    const texts = ['uno', 'dos', 'tres', 'cuatro', 'cinco'];

    const vectors = await buildEmbedder(client, { batchLimits: { maxSize: 2 } }).embed(texts);

    expect(client.embeddings.create).toHaveBeenCalledTimes(3);
    expect(client.embeddings.create.mock.calls.map(([body]) => body.input)).toEqual([
      ['uno', 'dos'],
      ['tres', 'cuatro'],
      ['cinco'],
    ]);
    expect(vectors).toEqual(texts.map(vectorFor));
  });

  it('informa los tokens de entrada de cada solicitud a onUsage', async () => {
    const client = createFakeClient(async ({ input }) => ({
      data: input.map((text, index) => ({ index, embedding: vectorFor(text) })),
      usage: { prompt_tokens: input.length * 3, total_tokens: input.length * 3 },
    }));
    const onUsage = vi.fn();

    await buildEmbedder(client, { batchLimits: { maxSize: 2 }, onUsage }).embed(['a', 'b', 'c']);

    expect(onUsage.mock.calls).toEqual([
      [{ model: 'text-embedding-3-small', inputTokens: 6 }],
      [{ model: 'text-embedding-3-small', inputTokens: 3 }],
    ]);
  });

  it('no llama a OpenAI ni crea el cliente con una lista vacía', async () => {
    const getClient = vi.fn();
    const embedder = createOpenAIEmbedder({ getClient, model: 'm', dimensions: DIMENSIONS });

    await expect(embedder.embed([])).resolves.toEqual([]);
    expect(getClient).not.toHaveBeenCalled();
  });

  it.each([[['hola', '']], [['   ']], [[42]], ['hola']])('rechaza la entrada %j', async (input) => {
    await expect(buildEmbedder(createFakeClient()).embed(input)).rejects.toThrow(TypeError);
  });

  it('falla si OpenAI devuelve vectores con otra dimensión', async () => {
    const client = createFakeClient(async ({ input }) => ({
      data: input.map((_, index) => ({ index, embedding: [0.1, 0.2] })),
    }));

    await expect(buildEmbedder(client).embed(['hola'])).rejects.toMatchObject({
      code: 'OPENAI_INVALID_RESPONSE',
    });
  });

  it('traduce los errores del SDK a errores del proyecto', async () => {
    const client = createFakeClient(async () => {
      throw new RateLimitError(429, { message: 'límite' }, 'límite', new Headers());
    });

    const promise = buildEmbedder(client).embed(['hola']);

    await expect(promise).rejects.toBeInstanceOf(ExternalServiceError);
    await expect(promise).rejects.toMatchObject({ code: 'OPENAI_RATE_LIMITED' });
  });

  it('falla con un mensaje claro al embeber sin OPENAI_API_KEY', async () => {
    const embedder = createOpenAIEmbedder({
      getClient: createOpenAIClientProvider({ timeoutMs: 1000, maxRetries: 0 }),
      model: 'text-embedding-3-small',
      dimensions: DIMENSIONS,
    });

    const promise = embedder.embed(['hola']);

    await expect(promise).rejects.toBeInstanceOf(AppError);
    await expect(promise).rejects.toThrow(/OPENAI_API_KEY/);
  });
});
