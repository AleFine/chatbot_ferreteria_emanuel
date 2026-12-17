import { randomUUID } from 'node:crypto';

const SAFE_REQUEST_ID = /^[\w.-]{1,128}$/;

// Reutiliza el x-request-id entrante si es seguro; si no, genera uno nuevo y lo devuelve en la respuesta.
export function requestId() {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    req.id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.set('X-Request-Id', req.id);
    next();
  };
}
