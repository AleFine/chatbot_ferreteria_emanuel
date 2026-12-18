import { ServiceUnavailableError, UnauthorizedError } from '../../errors/index.js';
import { createSecretMatcher } from '../../security/secret-matcher.js';

// Exige la cabecera X-API-Key; sin clave configurada responde 503 API_NOT_CONFIGURED.
export function requireApiKey(apiKey) {
  const matchesApiKey = apiKey ? createSecretMatcher(apiKey) : null;

  return (req, res, next) => {
    if (!matchesApiKey) {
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
    if (!matchesApiKey(provided)) {
      next(new UnauthorizedError('La clave de API no es válida'));
      return;
    }
    next();
  };
}
