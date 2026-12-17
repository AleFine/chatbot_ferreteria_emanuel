import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { createOpenAIClientProvider } from '../../../../src/shared/ai/openai-client.js';
import { AppError } from '../../../../src/shared/errors/index.js';

describe('createOpenAIClientProvider', () => {
  it('falla con un mensaje claro cuando falta OPENAI_API_KEY', () => {
    const getClient = createOpenAIClientProvider({ timeoutMs: 1000, maxRetries: 0 });

    let error;
    try {
      getClient();
    } catch (err) {
      error = err;
    }

    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe('OPENAI_NOT_CONFIGURED');
    expect(error.status).toBe(503);
    expect(error.message).toMatch(/OPENAI_API_KEY/);
  });

  it('crea el cliente una sola vez con el tiempo límite y los reintentos configurados', () => {
    const getClient = createOpenAIClientProvider({
      apiKey: 'openai-key-value',
      timeoutMs: 5000,
      maxRetries: 1,
    });

    const client = getClient();

    expect(client).toBeInstanceOf(OpenAI);
    expect(client.timeout).toBe(5000);
    expect(client.maxRetries).toBe(1);
    expect(getClient()).toBe(client);
  });
});
