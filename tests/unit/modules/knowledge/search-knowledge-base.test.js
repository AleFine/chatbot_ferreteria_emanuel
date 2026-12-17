import { describe, expect, it } from 'vitest';
import { createSearchKnowledgeBase } from '../../../../src/modules/knowledge/application/search-knowledge-base.js';
import { ValidationError } from '../../../../src/shared/errors/index.js';
import { createFakeEmbedder } from '../../helpers/fake-embedder.js';
import { createFakeVectorIndex } from '../../helpers/fake-vector-index.js';

const sundayFaq = {
  faqId: 10,
  category: 'hours',
  question: '¿Atienden los domingos o feriados?',
  answer: 'No atendemos domingos ni feriados.',
  score: 0.71,
};

function setup(searchResults = [sundayFaq]) {
  const embedder = createFakeEmbedder();
  const faqIndex = createFakeVectorIndex({ searchResults });
  const search = createSearchKnowledgeBase({ embedder, faqIndex, limit: 3, minScore: 0.4 });
  return { embedder, faqIndex, search };
}

describe('createSearchKnowledgeBase', () => {
  it('embebe la consulta normalizada y busca con el límite y el umbral configurados', async () => {
    const { embedder, faqIndex, search } = setup();

    const results = await search('  ¿abren   el domingo? ');

    expect(embedder.calls).toEqual([['¿abren el domingo?']]);
    expect(faqIndex.calls.searches).toEqual([
      { vector: [18, 1], options: { limit: 3, minScore: 0.4 } },
    ]);
    expect(results).toEqual([sundayFaq]);
  });

  it('devuelve una lista vacía si ninguna FAQ supera el umbral', async () => {
    const { search } = setup([]);

    await expect(search('¿venden pollo a la brasa?')).resolves.toEqual([]);
  });

  it('rechaza una consulta inválida sin llamar al embedder', async () => {
    const { embedder, search } = setup();

    await expect(search('   ')).rejects.toBeInstanceOf(ValidationError);
    expect(embedder.calls).toEqual([]);
  });
});
