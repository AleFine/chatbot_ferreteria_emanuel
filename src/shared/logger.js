import pino from 'pino';

const SECRET_KEYS = ['password', 'secret', 'token', 'accessToken', 'apiKey', 'api_key'];

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["x-hub-signature-256"]',
  'res.headers["set-cookie"]',
  ...SECRET_KEYS.flatMap((key) => [key, `*.${key}`]),
];

export function createLogger({ logLevel, isDevelopment }) {
  return pino({
    level: logLevel,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    ...(isDevelopment && {
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
      },
    }),
  });
}
