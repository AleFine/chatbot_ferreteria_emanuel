import { afterAll, describe, expect, it } from 'vitest';
import { createQdrantCollection } from '../../../src/shared/vector/qdrant-collection.js';
import {
  createTestQdrantClient,
  deleteCollections,
  testCollectionPrefix,
} from '../helpers/vector.js';

const client = createTestQdrantClient();
const prefix = testCollectionPrefix('collection');
const name = `${prefix}points`;
const missingName = `${prefix}missing`;
const collection = createQdrantCollection(client, {
  name,
  dimensions: 4,
  payloadIndexes: { category: 'keyword' },
});

afterAll(() => deleteCollections(client, [name, missingName]));

const points = [
  { id: 1, vector: [1, 0, 0, 0], payload: { category: 'a', content_hash: 'h1' } },
  { id: 2, vector: [0, 1, 0, 0], payload: { category: 'b', content_hash: 'h2' } },
  { id: 3, vector: [0.7, 0.7, 0, 0], payload: { category: 'a', content_hash: 'h3' } },
];

describe('createQdrantCollection contra Qdrant', () => {
  it('ensure crea la colección con distancia coseno e índices de payload y es idempotente', async () => {
    expect(await collection.ensure()).toEqual({ created: true });
    expect(await collection.ensure()).toEqual({ created: false });

    const info = await client.getCollection(name);
    expect(info.config.params.vectors).toMatchObject({ size: 4, distance: 'Cosine' });
    expect(info.payload_schema.category).toMatchObject({ data_type: 'keyword' });
  });

  it('ensure falla con un error claro si la colección existe con otra dimensión', async () => {
    const mismatched = createQdrantCollection(client, { name, dimensions: 8 });

    await expect(mismatched.ensure()).rejects.toMatchObject({
      code: 'VECTOR_COLLECTION_MISMATCH',
      message: expect.stringMatching(/dimensión 4 .*se esperaba dimensión 8/),
    });
  });

  it('upsert es idempotente: repetirlo no duplica puntos', async () => {
    await collection.upsert(points);
    await collection.upsert(points);

    expect((await client.count(name, { exact: true })).count).toBe(3);
    expect(await collection.listContentHashes()).toEqual(
      new Map([
        [1, 'h1'],
        [2, 'h2'],
        [3, 'h3'],
      ]),
    );
  });

  it('query descarta los puntos por debajo del umbral y respeta el límite', async () => {
    const strict = await collection.query([1, 0, 0, 0], { limit: 10, minScore: 0.9 });
    const loose = await collection.query([1, 0, 0, 0], { limit: 10, minScore: 0.5 });
    const limited = await collection.query([1, 0, 0, 0], { limit: 1 });

    expect(strict.map((point) => point.id)).toEqual([1]);
    expect(loose.map((point) => point.id)).toEqual([1, 3]);
    expect(loose[1].score).toBeCloseTo(Math.SQRT1_2, 3);
    expect(limited.map((point) => point.id)).toEqual([1]);
  });

  it('deleteByIds elimina solo los puntos indicados', async () => {
    await collection.deleteByIds([2, 3]);

    expect([...(await collection.listContentHashes()).keys()]).toEqual([1]);
  });

  it('listContentHashes recorre todas las páginas del scroll', async () => {
    const many = Array.from({ length: 300 }, (_, position) => ({
      id: 100 + position,
      vector: [0, 0, 1, 0],
      payload: { content_hash: `h${100 + position}` },
    }));

    await collection.upsert(many);

    expect((await collection.listContentHashes()).size).toBe(301);
  });

  it('las operaciones sobre una colección inexistente indican cómo crearla', async () => {
    const missing = createQdrantCollection(client, { name: missingName, dimensions: 4 });

    await expect(missing.query([1, 0, 0, 0], { limit: 1 })).rejects.toMatchObject({
      code: 'VECTOR_COLLECTION_NOT_FOUND',
    });
    await expect(missing.listContentHashes()).rejects.toThrow(/kb:index/);
  });
});
