import { createHash, timingSafeEqual } from 'node:crypto';
import { ServiceUnavailableError, UnauthorizedError } from '../../errors/index.js';

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest();

// Exige la cabecera X-API-Key; sin clave configurada responde 503 API_NOT_CONFIGURED.
export function requireApiKey(apiKey) {
  // Se comparan los hashes, de largo fijo, para no revelar la longitud ni el contenido de la clave.
  const expectedHash = apiKey ? sha256(apiKey) : null;

  return (req, res, next) => {
    if (!expectedHash) {
      next(
        new ServiceUnavailableError('La API no está configurada en el servidor', {
          code: 'API_NOT_CONFIGURED',
        }),
      );
      return;
    }

    const provided = req.get('x-api-key');
    if (!provided) {
      next(new UnauthorizedError('Falta la cabecera X-API-Key'));
      return;
    }
    if (!timingSafeEqual(sha256(provided), expectedHash)) {
      next(new UnauthorizedError('La clave de API no es válida'));
      return;
    }
    next();
  };
}
