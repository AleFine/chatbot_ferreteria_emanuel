import { describe, expect, it } from 'vitest';
import { createQdrantFaqIndex } from '../../../../src/modules/knowledge/infrastructure/qdrant-faq-index.js';
import { createFakeQdrantClient } from '../../helpers/fake-qdrant-client.js';

const fields = {
  category: 'services',
  question: '¿Qué métodos de pago aceptan?',
  answer: 'Aceptamos transferencias, Yape y Plin.',
};

describe('createQdrantFaqIndex', () => {
  it('usa el prefijo en el nombre de la colección', () => {
    const index = createQdrantFaqIndex({
      client: createFakeQdrantClient(),
      dimensions: 4,
      collectionPrefix: 'test_',
    });

    expect(index.collectionName).toBe('test_faq_knowledge');
  });

  it('guarda el id de MySQL como id del punto y la FAQ completa en el payload', async () => {
    const client = createFakeQdrantClient();
    const index = createQdrantFaqIndex({ client, dimensions: 2 });

    await index.upsert([{ id: 8, vector: [0.1, 0.2], contentHash: 'hash', fields }]);

    expect(client.calls.upsert).toEqual([
      {
        name: 'faq_knowledge',
        wait: true,
        points: [
          {
            id: 8,
            vector: [0.1, 0.2],
            payload: { faq_id: 8, ...fields, content_hash: 'hash' },
          },
        ],
      },
    ]);
  });

  it('busca con umbral y límite y devuelve las FAQ con su score', async () => {
    const client = createFakeQdrantClient({
      queryPoints: [{ id: 8, score: 0.66, payload: { faq_id: 8, ...fields, content_hash: 'h' } }],
    });
    const index = createQdrantFaqIndex({ client, dimensions: 2 });

    const results = await index.search([0.1, 0.2], { limit: 3, minScore: 0.4 });

    expect(client.calls.query).toEqual([
      {
        name: 'faq_knowledge',
        query: [0.1, 0.2],
        limit: 3,
        score_threshold: 0.4,
        with_payload: true,
      },
    ]);
    expect(results).toEqual([{ faqId: 8, ...fields, score: 0.66 }]);
  });
});
