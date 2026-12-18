import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../src/config/env.js';

const validEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  LOG_LEVEL: 'warn',
  TRUST_PROXY: 'loopback',
  DB_HOST: 'db.internal',
  DB_PORT: '3307',
  DB_NAME: 'ferreteria',
  DB_USER: 'ferreteria_app',
  DB_PASSWORD: 'db-password-value',
  DB_CONNECTION_LIMIT: '5',
  QDRANT_URL: 'http://127.0.0.1:6333',
  QDRANT_API_KEY: 'qdrant-key-value',
};

function omit(source, keys) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));
}

describe('loadConfig', () => {
  it('construye una configuración anidada con valores convertidos', () => {
    const config = loadConfig(validEnv);

    expect(config).toEqual({
      nodeEnv: 'test',
      isDevelopment: false,
      port: 4000,
      logLevel: 'warn',
      trustProxy: 'loopback',
      exposeErrorStack: false,
      db: {
        host: 'db.internal',
        port: 3307,
        name: 'ferreteria',
        user: 'ferreteria_app',
        password: 'db-password-value',
        connectionLimit: 5,
        ssl: { mode: 'required', caPath: undefined },
      },
      qdrant: {
        url: 'http://127.0.0.1:6333',
        apiKey: 'qdrant-key-value',
        collectionPrefix: '',
      },
      openai: { apiKey: undefined, timeoutMs: 30_000, maxRetries: 2 },
      embeddings: { model: 'text-embedding-3-small', dimensions: 1536 },
      languageModel: { model: 'gpt-6-luna', reasoningEffort: 'low', maxOutputTokens: 2048 },
      assistant: { maxToolRounds: 4, contextWindowMessages: 20, conversationIdleHours: 24 },
      knowledgeBase: {
        faqs: { minScore: 0.4, limit: 3 },
        products: { minScore: 0.4, limit: 5 },
      },
      api: {
        key: undefined,
        bodyLimitBytes: 32 * 1024,
        rateLimit: { windowMs: 60_000, max: 100, chatMax: 10 },
      },
      messenger: {
        appId: undefined,
        appSecret: undefined,
        pageAccessToken: undefined,
        verifyToken: undefined,
        webhookBodyLimitBytes: 1024 * 1024,
        graphApi: { version: 'v27.0', timeoutMs: 10_000, maxRetries: 2 },
      },
      tunnel: { ngrokDomain: undefined },
    });
  });

  it('convierte las variables de Messenger y del túnel', () => {
    const config = loadConfig({
      ...validEnv,
      META_APP_ID: '1234567890',
      META_APP_SECRET: 'app-secret-value',
      META_PAGE_ACCESS_TOKEN: 'page-token-value',
      META_VERIFY_TOKEN: 'verify-token-value',
      META_GRAPH_API_VERSION: 'v26.0',
      META_GRAPH_API_TIMEOUT_MS: '5000',
      META_GRAPH_API_MAX_RETRIES: '0',
      META_WEBHOOK_BODY_LIMIT: '256kb',
      NGROK_DOMAIN: 'mi-app.ngrok-free.dev',
    });

    expect(config.messenger).toEqual({
      appId: '1234567890',
      appSecret: 'app-secret-value',
      pageAccessToken: 'page-token-value',
      verifyToken: 'verify-token-value',
      webhookBodyLimitBytes: 256 * 1024,
      graphApi: { version: 'v26.0', timeoutMs: 5000, maxRetries: 0 },
    });
    expect(config.tunnel).toEqual({ ngrokDomain: 'mi-app.ngrok-free.dev' });
  });

  it.each([
    ['META_APP_ID', 'appId'],
    ['META_APP_SECRET', 'appSecret'],
    ['META_PAGE_ACCESS_TOKEN', 'pageAccessToken'],
    ['META_VERIFY_TOKEN', 'verifyToken'],
  ])('trata %s vacía como no definida', (name, key) => {
    expect(loadConfig({ ...validEnv, [name]: '  ' }).messenger[key]).toBeUndefined();
  });

  it.each([
    ['https://Mi-App.ngrok-free.dev/', 'mi-app.ngrok-free.dev'],
    ['http://demo.ngrok.app', 'demo.ngrok.app'],
    ['', undefined],
  ])('normaliza NGROK_DOMAIN=%j', (value, expected) => {
    expect(loadConfig({ ...validEnv, NGROK_DOMAIN: value }).tunnel.ngrokDomain).toBe(expected);
  });

  it('convierte las variables de la API REST', () => {
    const config = loadConfig({
      ...validEnv,
      API_KEY: 'k'.repeat(32),
      API_RATE_LIMIT_WINDOW_MS: '30000',
      API_RATE_LIMIT_MAX: '50',
      CHAT_RATE_LIMIT_MAX: '5',
      API_BODY_LIMIT: '64KB',
    });

    expect(config.api).toEqual({
      key: 'k'.repeat(32),
      bodyLimitBytes: 64 * 1024,
      rateLimit: { windowMs: 30_000, max: 50, chatMax: 5 },
    });
  });

  it.each([
    ['2048', 2048],
    ['1mb', 1024 * 1024],
    [' 16 kb ', 16 * 1024],
  ])('interpreta API_BODY_LIMIT=%j en bytes', (value, expected) => {
    expect(loadConfig({ ...validEnv, API_BODY_LIMIT: value }).api.bodyLimitBytes).toBe(expected);
  });

  it.each(['', '   '])('trata API_KEY=%j como no definida', (value) => {
    expect(loadConfig({ ...validEnv, API_KEY: value }).api.key).toBeUndefined();
  });

  it('rechaza una API_KEY de menos de 32 caracteres sin mostrar su valor', () => {
    expect(() => loadConfig({ ...validEnv, API_KEY: 'clave-corta-secreta' })).toThrow(/API_KEY/);
    expect(() => loadConfig({ ...validEnv, API_KEY: 'clave-corta-secreta' })).not.toThrow(
      /clave-corta-secreta/,
    );
  });

  it('convierte las variables de OpenAI y de la base de conocimiento', () => {
    const config = loadConfig({
      ...validEnv,
      QDRANT_COLLECTION_PREFIX: 'test_',
      OPENAI_API_KEY: 'openai-key-value',
      OPENAI_EMBEDDING_MODEL: 'text-embedding-3-large',
      EMBEDDING_DIMENSIONS: '256',
      OPENAI_TIMEOUT_MS: '5000',
      OPENAI_MAX_RETRIES: '0',
      KB_FAQ_MIN_SCORE: '0.55',
      KB_FAQ_LIMIT: '2',
      KB_PRODUCT_MIN_SCORE: '0.3',
      KB_PRODUCT_LIMIT: '8',
    });

    expect(config.qdrant.collectionPrefix).toBe('test_');
    expect(config.openai).toEqual({ apiKey: 'openai-key-value', timeoutMs: 5000, maxRetries: 0 });
    expect(config.embeddings).toEqual({ model: 'text-embedding-3-large', dimensions: 256 });
    expect(config.knowledgeBase).toEqual({
      faqs: { minScore: 0.55, limit: 2 },
      products: { minScore: 0.3, limit: 8 },
    });
  });

  it('convierte las variables del modelo conversacional y del asistente', () => {
    const config = loadConfig({
      ...validEnv,
      OPENAI_MODEL: 'gpt-6-sol',
      OPENAI_REASONING_EFFORT: 'medium',
      AGENT_MAX_OUTPUT_TOKENS: '4096',
      AGENT_MAX_TOOL_ROUNDS: '6',
      CONTEXT_WINDOW_MESSAGES: '30',
      CONVERSATION_IDLE_HOURS: '0.5',
    });

    expect(config.languageModel).toEqual({
      model: 'gpt-6-sol',
      reasoningEffort: 'medium',
      maxOutputTokens: 4096,
    });
    expect(config.assistant).toEqual({
      maxToolRounds: 6,
      contextWindowMessages: 30,
      conversationIdleHours: 0.5,
    });
  });

  it.each(['', '   '])('trata OPENAI_API_KEY=%j como no definida', (value) => {
    expect(loadConfig({ ...validEnv, OPENAI_API_KEY: value }).openai.apiKey).toBeUndefined();
  });

  it.each([
    ['KB_FAQ_MIN_SCORE', '1.5'],
    ['KB_PRODUCT_MIN_SCORE', '-0.1'],
    ['KB_FAQ_LIMIT', '0'],
    ['KB_PRODUCT_LIMIT', '21'],
    ['EMBEDDING_DIMENSIONS', '0'],
    ['OPENAI_MAX_RETRIES', '-1'],
    ['OPENAI_TIMEOUT_MS', '10'],
    ['QDRANT_COLLECTION_PREFIX', 'test prefijo'],
    ['OPENAI_REASONING_EFFORT', 'extremo'],
    ['AGENT_MAX_TOOL_ROUNDS', '0'],
    ['AGENT_MAX_TOOL_ROUNDS', '11'],
    ['AGENT_MAX_OUTPUT_TOKENS', '100'],
    ['CONTEXT_WINDOW_MESSAGES', '1'],
    ['CONVERSATION_IDLE_HOURS', '0'],
    ['OPENAI_MODEL', '  '],
    ['API_RATE_LIMIT_WINDOW_MS', '999'],
    ['API_RATE_LIMIT_MAX', '0'],
    ['CHAT_RATE_LIMIT_MAX', 'diez'],
    ['API_BODY_LIMIT', '512b'],
    ['API_BODY_LIMIT', '2mb'],
    ['API_BODY_LIMIT', '1gb'],
    ['META_APP_ID', 'app-123'],
    ['META_GRAPH_API_VERSION', '27.0'],
    ['META_GRAPH_API_VERSION', 'v27'],
    ['META_GRAPH_API_TIMEOUT_MS', '500'],
    ['META_GRAPH_API_MAX_RETRIES', '6'],
    ['META_WEBHOOK_BODY_LIMIT', '2mb'],
    ['NGROK_DOMAIN', 'mi app.ngrok.dev'],
    ['NGROK_DOMAIN', 'localhost'],
  ])('rechaza %s=%s', (name, value) => {
    expect(() => loadConfig({ ...validEnv, [name]: value })).toThrow(new RegExp(name));
  });

  it('aplica valores por defecto a las variables opcionales', () => {
    const config = loadConfig(
      omit(validEnv, [
        'NODE_ENV',
        'PORT',
        'LOG_LEVEL',
        'TRUST_PROXY',
        'DB_HOST',
        'DB_PORT',
        'DB_CONNECTION_LIMIT',
      ]),
    );

    expect(config).toMatchObject({
      nodeEnv: 'development',
      isDevelopment: true,
      port: 3000,
      logLevel: 'info',
      trustProxy: false,
      exposeErrorStack: false,
      db: { host: '127.0.0.1', port: 3306, connectionLimit: 10 },
    });
  });

  it.each([
    ['true', true],
    ['false', false],
  ])('interpreta EXPOSE_ERROR_STACK=%s', (value, expected) => {
    expect(loadConfig({ ...validEnv, EXPOSE_ERROR_STACK: value }).exposeErrorStack).toBe(expected);
  });

  it('lee el modo TLS de MySQL y la ruta de la CA', () => {
    const config = loadConfig({
      ...validEnv,
      DB_SSL_MODE: 'verify_identity',
      DB_SSL_CA: '/certs/ca.pem',
    });

    expect(config.db.ssl).toEqual({ mode: 'verify_identity', caPath: '/certs/ca.pem' });
  });

  it('rechaza modos TLS de MySQL desconocidos', () => {
    expect(() => loadConfig({ ...validEnv, DB_SSL_MODE: 'preferred' })).toThrow(/DB_SSL_MODE/);
  });

  it('rechaza valores de EXPOSE_ERROR_STACK que no sean true o false', () => {
    expect(() => loadConfig({ ...validEnv, EXPOSE_ERROR_STACK: 'yes' })).toThrow(
      /EXPOSE_ERROR_STACK/,
    );
  });

  it.each([
    ['true', true],
    ['false', false],
    ['2', 2],
    ['10.0.0.0/8, loopback', '10.0.0.0/8, loopback'],
  ])('interpreta TRUST_PROXY=%s', (value, expected) => {
    expect(loadConfig({ ...validEnv, TRUST_PROXY: value }).trustProxy).toEqual(expected);
  });

  it('devuelve un objeto congelado en todos sus niveles', () => {
    const config = loadConfig(validEnv);

    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.db)).toBe(true);
    expect(Object.isFrozen(config.qdrant)).toBe(true);
    expect(Object.isFrozen(config.openai)).toBe(true);
    expect(Object.isFrozen(config.embeddings)).toBe(true);
    expect(Object.isFrozen(config.languageModel)).toBe(true);
    expect(Object.isFrozen(config.assistant)).toBe(true);
    expect(Object.isFrozen(config.knowledgeBase)).toBe(true);
    expect(Object.isFrozen(config.knowledgeBase.faqs)).toBe(true);
    expect(Object.isFrozen(config.knowledgeBase.products)).toBe(true);
    expect(Object.isFrozen(config.api)).toBe(true);
    expect(Object.isFrozen(config.api.rateLimit)).toBe(true);
    expect(Object.isFrozen(config.messenger)).toBe(true);
    expect(Object.isFrozen(config.messenger.graphApi)).toBe(true);
    expect(Object.isFrozen(config.tunnel)).toBe(true);
  });

  it('lista las variables faltantes', () => {
    const incomplete = omit(validEnv, ['DB_PASSWORD', 'QDRANT_API_KEY']);

    expect(() => loadConfig(incomplete)).toThrow(/DB_PASSWORD/);
    expect(() => loadConfig(incomplete)).toThrow(/QDRANT_API_KEY/);
  });

  it('lista las variables inválidas sin exponer sus valores', () => {
    const env = {
      ...validEnv,
      PORT: 'puerto-secreto',
      NODE_ENV: 'entorno-secreto',
      QDRANT_URL: 'ftp://host-secreto',
      OPENAI_API_KEY: 'openai-key-value',
      KB_FAQ_LIMIT: 'limite-secreto',
      META_APP_SECRET: 'meta-secret-value',
      META_GRAPH_API_VERSION: 'version-secreta',
    };

    let error;
    try {
      loadConfig(env);
    } catch (err) {
      error = err;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/PORT/);
    expect(error.message).toMatch(/NODE_ENV/);
    expect(error.message).toMatch(/QDRANT_URL/);
    expect(error.message).toMatch(/KB_FAQ_LIMIT/);
    expect(error.message).toMatch(/META_GRAPH_API_VERSION/);
    expect(error.message).not.toMatch(
      /puerto-secreto|entorno-secreto|host-secreto|limite-secreto|version-secreta/,
    );
    expect(error.message).not.toMatch(
      /db-password-value|qdrant-key-value|openai-key-value|meta-secret-value/,
    );
  });
});
