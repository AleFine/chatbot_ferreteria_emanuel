import { z } from 'zod';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../pagination.js';

export const MAX_OFFSET = 1_000_000;

// Entero sin signo recibido como texto en la ruta o en la query string.
function integerString(message, { min, max }) {
  return z
    .string({ error: message })
    .regex(/^\d{1,16}$/, message)
    .transform(Number)
    .pipe(z.number().min(min, message).max(max, message));
}

export const idSchema = integerString('Debe ser un id numérico positivo', {
  min: 1,
  max: Number.MAX_SAFE_INTEGER,
});

export const paginationQuerySchema = z.object({
  limit: integerString(`Debe ser un entero entre 1 y ${MAX_PAGE_SIZE}`, {
    min: 1,
    max: MAX_PAGE_SIZE,
  }).default(DEFAULT_PAGE_SIZE),
  offset: integerString(`Debe ser un entero entre 0 y ${MAX_OFFSET}`, {
    min: 0,
    max: MAX_OFFSET,
  }).default(0),
});

export function booleanQuery(defaultValue = false) {
  return z
    .enum(['true', 'false'], { error: 'Debe ser true o false' })
    .default(String(defaultValue))
    .transform((value) => value === 'true');
}

export function enumQuery(values) {
  return z.enum(values, { error: `Debe ser uno de: ${values.join(', ')}` });
}

export function paginated(data, { limit, offset, total }) {
  return { data, pagination: { limit, offset, total } };
}
