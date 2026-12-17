import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/shared/errors/index.js';
import { MAX_SEARCH_QUERY_LENGTH, parseSearchQuery } from '../../../src/shared/search-query.js';

describe('parseSearchQuery', () => {
  it('recorta la consulta y colapsa los espacios internos', () => {
    expect(parseSearchQuery('  fierro   de\n media  ')).toBe('fierro de media');
  });

  it('acepta una consulta con la longitud máxima', () => {
    const query = 'a'.repeat(MAX_SEARCH_QUERY_LENGTH);

    expect(parseSearchQuery(query)).toBe(query);
  });

  it.each([
    ['vacía', ''],
    ['solo espacios', '   \n '],
    ['demasiado larga', 'a'.repeat(MAX_SEARCH_QUERY_LENGTH + 1)],
    ['no textual', 42],
    ['ausente', undefined],
  ])('rechaza una consulta %s', (_, query) => {
    expect(() => parseSearchQuery(query)).toThrow(ValidationError);
  });
});
