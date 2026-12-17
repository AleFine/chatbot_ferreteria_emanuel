import { NotFoundError } from '../../errors/index.js';

export function notFound(req, res, next) {
  next(new NotFoundError(`Ruta no encontrada: ${req.method} ${req.path}`));
}
