import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

const portSchema = z.coerce.number().int().min(1).max(65535);

// Una cadena vacía equivale a no definir la variable.
const optionalStringSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

// Similitud coseno mínima para aceptar un resultado de búsqueda.
const minScoreSchema = z.coerce.number().min(0).max(1);

const resultLimitSchema = z.coerce.number().int().min(1).max(20);

const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

export const MIN_API_KEY_LENGTH = 32;

const BYTE_UNITS = { b: 1, kb: 1024, mb: 1024 * 1024 };
const BYTE_SIZE_PATTERN = /^(\d{1,7})\s*(b|kb|mb)?$/;

// Tamaño como '32kb', '1mb' o '2048' (bytes), convertido a bytes; entre 1 KB y 1 MB.
function bodyLimitSchema(defaultValue) {
  return z
    .string()
    .trim()
    .toLowerCase()
    .regex(BYTE_SIZE_PATTERN, 'Usa un tamaño como 32kb, 1mb o un número de bytes')
    .default(defaultValue)
    .transform((value) => {
      const [, amount, unit = 'b'] = BYTE_SIZE_PATTERN.exec(value);
      return Number(amount) * BYTE_UNITS[unit];
    })
    .pipe(
      z
        .number()
        .min(BYTE_UNITS.kb, 'Debe ser de al menos 1kb')
        .max(BYTE_UNITS.mb, 'Debe ser de como máximo 1mb'),
    );
}

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// Dominio sin esquema ni barra final; también acepta la URL completa.
const domainSchema = optionalStringSchema
  .transform((value) =>
    value
      ?.replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '')
      .toLowerCase(),
  )
  .pipe(z.string().regex(DOMAIN_PATTERN, 'Usa un dominio como mi-app.ngrok-free.dev').optional());

// Acepta booleano, número de saltos o lista de direcciones/subredes de confianza.
const trustProxySchema = z
  .string()
  .trim()
  .min(1)
  .default('false')
  .transform((value) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (/^\d+$/.test(value)) return Number(value);
    return value;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: portSchema.default(3000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  TRUST_PROXY: trustProxySchema,
  EXPOSE_ERROR_STACK: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  DB_HOST: z.string().trim().min(1).default('127.0.0.1'),
  DB_PORT: portSchema.default(3306),
  DB_NAME: z.string().trim().min(1),
  DB_USER: z.string().trim().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(100).default(10),
  DB_SSL_MODE: z.enum(['disabled', 'required', 'verify_identity']).default('required'),
  DB_SSL_CA: optionalStringSchema,
  QDRANT_URL: z.url({ protocol: /^https?$/ }),
  QDRANT_API_KEY: z.string().min(1),
  QDRANT_COLLECTION_PREFIX: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]*$/, 'Solo se permiten letras, números, "_" y "-"')
    .default(''),
  OPENAI_API_KEY: optionalStringSchema,
  OPENAI_EMBEDDING_MODEL: z.string().trim().min(1).default('text-embedding-3-small'),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().min(1).max(3072).default(1536),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600_000).default(30_000),
  OPENAI_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(2),
  OPENAI_MODEL: z.string().trim().min(1).default('gpt-6-luna'),
  OPENAI_REASONING_EFFORT: z.enum(REASONING_EFFORTS).default('low'),
  AGENT_MAX_TOOL_ROUNDS: z.coerce.number().int().min(1).max(10).default(4),
  AGENT_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(32_000).default(2048),
  CONTEXT_WINDOW_MESSAGES: z.coerce.number().int().min(2).max(100).default(20),
  CONVERSATION_IDLE_HOURS: z.coerce.number().positive().max(720).default(24),
  KB_FAQ_MIN_SCORE: minScoreSchema.default(0.4),
  KB_FAQ_LIMIT: resultLimitSchema.default(3),
  KB_PRODUCT_MIN_SCORE: minScoreSchema.default(0.4),
  KB_PRODUCT_LIMIT: resultLimitSchema.default(5),
  API_KEY: optionalStringSchema.pipe(
    z
      .string()
      .min(MIN_API_KEY_LENGTH, `Debe tener al menos ${MIN_API_KEY_LENGTH} caracteres`)
      .optional(),
  ),
  API_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(86_400_000).default(60_000),
  API_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(100),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(10),
  API_BODY_LIMIT: bodyLimitSchema('32kb'),
  META_APP_ID: optionalStringSchema.pipe(
    z.string().regex(/^\d+$/, 'Debe ser el identificador numérico de la app').optional(),
  ),
  META_APP_SECRET: optionalStringSchema,
  META_PAGE_ACCESS_TOKEN: optionalStringSchema,
  META_VERIFY_TOKEN: optionalStringSchema,
  META_GRAPH_API_VERSION: z
    .string()
    .trim()
    .regex(/^v\d+\.\d+$/, 'Usa una versión como v27.0')
    .default('v27.0'),
  META_GRAPH_API_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(10_000),
  META_GRAPH_API_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  META_WEBHOOK_BODY_LIMIT: bodyLimitSchema('1mb'),
  NGROK_DOMAIN: domainSchema,
});

// Describe cada problema por nombre de variable sin incluir su valor.
function formatIssues(issues) {
  return issues
    .map((issue) => `  - ${issue.path.map(String).join('.')}: ${issue.message}`)
    .join('\n');
}

export function loadConfig(env = process.env) {
  const result = envSchema.safeParse(env);

  if (!result.success) {
    throw new Error(`Configuración de entorno inválida:\n${formatIssues(result.error.issues)}`);
  }

  const vars = result.data;

  return Object.freeze({
    nodeEnv: vars.NODE_ENV,
    isDevelopment: vars.NODE_ENV === 'development',
    port: vars.PORT,
    logLevel: vars.LOG_LEVEL,
    trustProxy: vars.TRUST_PROXY,
    exposeErrorStack: vars.EXPOSE_ERROR_STACK,
    db: Object.freeze({
      host: vars.DB_HOST,
      port: vars.DB_PORT,
      name: vars.DB_NAME,
      user: vars.DB_USER,
      password: vars.DB_PASSWORD,
      connectionLimit: vars.DB_CONNECTION_LIMIT,
      ssl: Object.freeze({ mode: vars.DB_SSL_MODE, caPath: vars.DB_SSL_CA }),
    }),
    qdrant: Object.freeze({
      url: vars.QDRANT_URL,
      apiKey: vars.QDRANT_API_KEY,
      collectionPrefix: vars.QDRANT_COLLECTION_PREFIX,
    }),
    openai: Object.freeze({
      apiKey: vars.OPENAI_API_KEY,
      timeoutMs: vars.OPENAI_TIMEOUT_MS,
      maxRetries: vars.OPENAI_MAX_RETRIES,
    }),
    embeddings: Object.freeze({
      model: vars.OPENAI_EMBEDDING_MODEL,
      dimensions: vars.EMBEDDING_DIMENSIONS,
    }),
    languageModel: Object.freeze({
      model: vars.OPENAI_MODEL,
      reasoningEffort: vars.OPENAI_REASONING_EFFORT,
      maxOutputTokens: vars.AGENT_MAX_OUTPUT_TOKENS,
    }),
    assistant: Object.freeze({
      maxToolRounds: vars.AGENT_MAX_TOOL_ROUNDS,
      contextWindowMessages: vars.CONTEXT_WINDOW_MESSAGES,
      conversationIdleHours: vars.CONVERSATION_IDLE_HOURS,
    }),
    knowledgeBase: Object.freeze({
      faqs: Object.freeze({ minScore: vars.KB_FAQ_MIN_SCORE, limit: vars.KB_FAQ_LIMIT }),
      products: Object.freeze({
        minScore: vars.KB_PRODUCT_MIN_SCORE,
        limit: vars.KB_PRODUCT_LIMIT,
      }),
    }),
    api: Object.freeze({
      key: vars.API_KEY,
      bodyLimitBytes: vars.API_BODY_LIMIT,
      rateLimit: Object.freeze({
        windowMs: vars.API_RATE_LIMIT_WINDOW_MS,
        max: vars.API_RATE_LIMIT_MAX,
        chatMax: vars.CHAT_RATE_LIMIT_MAX,
      }),
    }),
    messenger: Object.freeze({
      appId: vars.META_APP_ID,
      appSecret: vars.META_APP_SECRET,
      pageAccessToken: vars.META_PAGE_ACCESS_TOKEN,
      verifyToken: vars.META_VERIFY_TOKEN,
      webhookBodyLimitBytes: vars.META_WEBHOOK_BODY_LIMIT,
      graphApi: Object.freeze({
        version: vars.META_GRAPH_API_VERSION,
        timeoutMs: vars.META_GRAPH_API_TIMEOUT_MS,
        maxRetries: vars.META_GRAPH_API_MAX_RETRIES,
      }),
    }),
    tunnel: Object.freeze({ ngrokDomain: vars.NGROK_DOMAIN }),
  });
}
