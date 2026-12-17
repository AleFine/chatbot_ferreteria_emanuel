import OpenAI from 'openai';
import { AppError } from '../errors/index.js';

export function assertOpenAIConfigured({ apiKey }) {
  if (!apiKey) {
    throw new AppError(
      'Falta OPENAI_API_KEY: defínela en el entorno para usar los servicios de OpenAI',
      {
        code: 'OPENAI_NOT_CONFIGURED',
        status: 503,
      },
    );
  }
}

// Crea el cliente en el primer uso para que la aplicación arranque sin OPENAI_API_KEY.
export function createOpenAIClientProvider({ apiKey, timeoutMs, maxRetries }) {
  let client;

  return function getOpenAIClient() {
    assertOpenAIConfigured({ apiKey });
    client ??= new OpenAI({ apiKey, timeout: timeoutMs, maxRetries });
    return client;
  };
}
