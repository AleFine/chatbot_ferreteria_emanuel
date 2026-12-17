import { describe, expect, it } from 'vitest';
import { AppError } from '../../../../src/shared/errors/index.js';
import { createQdrantCollection } from '../../../../src/shared/vector/qdrant-collection.js';
import { createFakeQdrantClient } from '../../helpers/fake-qdrant-client.js';

describe('createQdrantCollection', () => {
  it('indica cómo crear la colección cuando Qdrant responde 404', async () => {
    const notFound = Object.assign(new Error('Not Found'), { status: 404 });
    const collection = createQdrantCollection(createFakeQdrantClient({ queryError: notFound }), {
      name: 'faq_knowledge',
      dimensions: 2,
    });

    const promise = collection.query([0.1, 0.2], { limit: 3 });

    await expect(promise).rejects.toBeInstanceOf(AppError);
    await expect(promise).rejects.toMatchObject({ code: 'VECTOR_COLLECTION_NOT_FOUND' });
    await expect(promise).rejects.toThrow(/faq_knowledge.*kb:index/);
  });

  it('propaga intactos los demás errores de Qdrant', async () => {
    const unavailable = Object.assign(new Error('Service Unavailable'), { status: 503 });
    const collection = createQdrantCollection(createFakeQdrantClient({ queryError: unavailable }), {
      name: 'faq_knowledge',
      dimensions: 2,
    });

    await expect(collection.query([0.1, 0.2], { limit: 3 })).rejects.toBe(unavailable);
  });

  it('parte las escrituras en lotes y no llama a Qdrant para borrar una lista vacía', async () => {
    const client = createFakeQdrantClient();
    const collection = createQdrantCollection(client, { name: 'c', dimensions: 1 });
    const points = Array.from({ length: 130 }, (_, id) => ({ id, vector: [1], payload: {} }));

    await collection.upsert(points);
    await collection.deleteByIds([]);

    expect(client.calls.upsert.map((call) => call.points.length)).toEqual([128, 2]);
    expect(client.calls.upsert.every((call) => call.wait === true)).toBe(true);
    expect(client.calls.delete).toEqual([]);
  });
});
