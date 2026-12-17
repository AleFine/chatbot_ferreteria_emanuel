import { z } from 'zod';
import { ValidationError } from './errors/index.js';

export const MAX_SEARCH_QUERY_LENGTH = 500;

const searchQuerySchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(MAX_SEARCH_QUERY_LENGTH));

// Devuelve la consulta recortada y con los espacios internos colapsados.
export function parseSearchQuery(query) {
  const result = searchQuerySchema.safeParse(query);
  if (!result.success) {
    throw new ValidationError(
      `La consulta debe ser un texto no vacío de hasta ${MAX_SEARCH_QUERY_LENGTH} caracteres`,
    );
  }
  return result.data;
}
