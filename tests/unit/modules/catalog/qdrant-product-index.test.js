import { describe, expect, it } from 'vitest';
import { createQdrantProductIndex } from '../../../../src/modules/catalog/infrastructure/qdrant-product-index.js';
import { createFakeQdrantClient } from '../../helpers/fake-qdrant-client.js';

describe('createQdrantProductIndex', () => {
  it('guarda solo id, nombre y hash en el payload, nunca precio ni stock', async () => {
    const client = createFakeQdrantClient();
    const index = createQdrantProductIndex({ client, dimensions: 2 });

    await index.upsert([
      {
        id: 7,
        vector: [0.3, 0.4],
        contentHash: 'hash',
        fields: { name: 'Cinta Métrica de 5 metros' },
        priceCents: 1700,
        stock: 8,
      },
    ]);

    const [{ name, points }] = client.calls.upsert;
    expect(name).toBe('product_catalog');
    expect(points).toEqual([
      {
        id: 7,
        vector: [0.3, 0.4],
        payload: { product_id: 7, name: 'Cinta Métrica de 5 metros', content_hash: 'hash' },
      },
    ]);
  });

  it('devuelve los candidatos con su id de producto y score', async () => {
    const client = createFakeQdrantClient({
      queryPoints: [{ id: 7, score: 0.52, payload: { product_id: 7, name: 'Cinta' } }],
    });
    const index = createQdrantProductIndex({ client, dimensions: 2 });

    const results = await index.search([0.3, 0.4], { limit: 5, minScore: 0.35 });

    expect(client.calls.query[0]).toMatchObject({
      limit: 5,
      score_threshold: 0.35,
      with_payload: ['product_id', 'name'],
    });
    expect(results).toEqual([{ productId: 7, name: 'Cinta', score: 0.52 }]);
  });
});
