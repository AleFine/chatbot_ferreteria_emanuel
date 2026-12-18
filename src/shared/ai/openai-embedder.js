import { ExternalServiceError } from '../errors/index.js';
import { translateOpenAIError } from './openai-errors.js';

// La API acepta hasta 2048 entradas y 300 000 tokens por solicitud; los caracteres acotan los tokens con holgura.
const MAX_BATCH_SIZE = 256;
const MAX_BATCH_CHARS = 200_000;

// Agrupa los textos en lotes consecutivos que respetan ambos límites; un texto largo va solo en su lote.
export function splitIntoBatches(
  texts,
  { maxSize = MAX_BATCH_SIZE, maxChars = MAX_BATCH_CHARS } = {},
) {
  const batches = [];
  let current = [];
  let currentChars = 0;

  for (const text of texts) {
    if (
      current.length > 0 &&
      (current.length >= maxSize || currentChars + text.length > maxChars)
    ) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(text);
    currentChars += text.length;
  }
  if (current.length > 0) batches.push(current);

  return batches;
}

function assertTexts(texts) {
  if (!Array.isArray(texts) || texts.some((text) => typeof text !== 'string' || !text.trim())) {
    throw new TypeError('embed espera un arreglo de textos no vacíos');
  }
}

/**
 * Adaptador del puerto embedder: { model, dimensions, embed(texts) → vectores en el mismo orden }.
 * onUsage, si se indica, recibe { model, inputTokens } por cada solicitud a la API.
 */
export function createOpenAIEmbedder({ getClient, model, dimensions, batchLimits, onUsage }) {
  async function embedBatch(client, input) {
    let response;
    try {
      response = await client.embeddings.create({ model, input, dimensions });
    } catch (err) {
      throw translateOpenAIError(err);
    }
    onUsage?.({ model, inputTokens: response.usage?.prompt_tokens ?? 0 });

    const vectors = [...response.data]
      .sort((a, b) => a.index - b.index)
      .map((item) => item.embedding);
    if (vectors.length !== input.length || vectors.some((vector) => vector.length !== dimensions)) {
      throw new ExternalServiceError('OpenAI devolvió embeddings con un formato inesperado', {
        code: 'OPENAI_INVALID_RESPONSE',
        details: { provider: 'openai', expected: input.length, received: vectors.length },
      });
    }
    return vectors;
  }

  async function embed(texts) {
    assertTexts(texts);
    if (texts.length === 0) return [];

    const client = getClient();
    const vectors = [];
    for (const batch of splitIntoBatches(texts, batchLimits)) {
      vectors.push(...(await embedBatch(client, batch)));
    }
    return vectors;
  }

  return { model, dimensions, embed };
}
