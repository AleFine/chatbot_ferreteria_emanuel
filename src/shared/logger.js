import pino from 'pino';
import { PERSONAL_DATA_KEYS, REDACTED } from './privacy/personal-data.js';

const SECRET_KEYS = ['password', 'secret', 'token', 'accessToken', 'apiKey', 'api_key'];

// Datos personales hasta tres niveles de profundidad, también dentro de listas.
const PERSONAL_DATA_PATHS = PERSONAL_DATA_KEYS.flatMap((key) => [
  key,
  `*.${key}`,
  `*.*.${key}`,
  `*[*].${key}`,
  `*[*].*.${key}`,
]);

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["x-hub-signature-256"]',
  'res.headers["set-cookie"]',
  ...SECRET_KEYS.flatMap((key) => [key, `*.${key}`]),
  ...PERSONAL_DATA_PATHS,
];

// destination permite dirigir los logs a otro flujo, por ejemplo en las pruebas.
export function createLogger({ logLevel, isDevelopment }, destination) {
  const options = {
    level: logLevel,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    ...(isDevelopment &&
      !destination && {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
        },
      }),
  };
  return destination ? pino(options, destination) : pino(options);
}
