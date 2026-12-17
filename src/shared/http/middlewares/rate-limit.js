import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { TooManyRequestsError } from '../../errors/index.js';

// Límite por IP del cliente en una ventana fija; req.ip respeta TRUST_PROXY.
// Al superarlo responde 429 RATE_LIMITED con Retry-After y las cabeceras RateLimit.
export function createRateLimiter({ windowMs, limit, logger }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    handler: (req, res, next) => next(new TooManyRequestsError()),
    logger,
  });
}
