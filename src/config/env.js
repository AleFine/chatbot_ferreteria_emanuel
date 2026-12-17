import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

const portSchema = z.coerce.number().int().min(1).max(65535);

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
  QDRANT_URL: z.url({ protocol: /^https?$/ }),
  QDRANT_API_KEY: z.string().min(1),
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
    }),
    qdrant: Object.freeze({
      url: vars.QDRANT_URL,
      apiKey: vars.QDRANT_API_KEY,
    }),
  });
}
