import { describe, expect, it } from 'vitest';
import { contentHash, syncVectorIndex } from '../../../../src/shared/vector/index-sync.js';
import { createFakeEmbedder } from '../../helpers/fake-embedder.js';
import { createFakeVectorIndex } from '../../helpers/fake-vector-index.js';

const documents = [
  { id: 1, text: 'Cemento Portland', fields: { name: 'Cemento' } },
  { id: 2, text: 'Fierro corrugado', fields: { name: 'Fierro' } },
];

function hashFor(doc, embedder) {
  return contentHash({
    model: embedder.model,
    dimensions: embedder.dimensions,
    text: doc.text,
    fields: doc.fields,
  });
}

describe('contentHash', () => {
  const base = { model: 'm', dimensions: 2, text: 'texto', fields: { name: 'a' } };

  it('es determinista', () => {
    expect(contentHash(base)).toBe(contentHash({ ...base }));
    expect(contentHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['el texto', { text: 'otro texto' }],
    ['los campos', { fields: { name: 'b' } }],
    ['el modelo', { model: 'otro-modelo' }],
    ['la dimensión', { dimensions: 3 }],
  ])('cambia si cambia %s', (_, change) => {
    expect(contentHash({ ...base, ...change })).not.toBe(contentHash(base));
  });
});

describe('syncVectorIndex', () => {
  it('asegura el índice y embebe todos los documentos la primera vez', async () => {
    const embedder = createFakeEmbedder();
    const index = createFakeVectorIndex();

    const report = await syncVectorIndex({ documents, index, embedder });

    expect(report).toEqual({ indexed: 2, unchanged: 0, removed: 0 });
    expect(index.calls.ensure).toBe(1);
    expect(embedder.calls).toEqual([['Cemento Portland', 'Fierro corrugado']]);
    expect(index.calls.upserted).toEqual([
      {
        ...documents[0],
        contentHash: hashFor(documents[0], embedder),
        vector: [16, 1],
      },
      {
        ...documents[1],
        contentHash: hashFor(documents[1], embedder),
        vector: [16, 1],
      },
    ]);
  });

  it('no embebe ni actualiza los documentos cuyo hash no cambió', async () => {
    const embedder = createFakeEmbedder();
    const index = createFakeVectorIndex({
      hashes: new Map(documents.map((doc) => [doc.id, hashFor(doc, embedder)])),
    });

    const report = await syncVectorIndex({ documents, index, embedder });

    expect(report).toEqual({ indexed: 0, unchanged: 2, removed: 0 });
    expect(embedder.calls).toEqual([]);
    expect(index.calls.upserted).toEqual([]);
  });

  it('re-embebe solo los documentos modificados', async () => {
    const embedder = createFakeEmbedder();
    const index = createFakeVectorIndex({
      hashes: new Map([
        [1, hashFor(documents[0], embedder)],
        [2, 'hash-anterior'],
      ]),
    });

    const report = await syncVectorIndex({ documents, index, embedder });

    expect(report).toEqual({ indexed: 1, unchanged: 1, removed: 0 });
    expect(embedder.calls).toEqual([['Fierro corrugado']]);
    expect(index.calls.upserted.map((entry) => entry.id)).toEqual([2]);
  });

  it('con force re-embebe todos aunque no hayan cambiado', async () => {
    const embedder = createFakeEmbedder();
    const index = createFakeVectorIndex({
      hashes: new Map(documents.map((doc) => [doc.id, hashFor(doc, embedder)])),
    });

    const report = await syncVectorIndex({ documents, index, embedder, force: true });

    expect(report).toEqual({ indexed: 2, unchanged: 0, removed: 0 });
    expect(index.calls.upserted.map((entry) => entry.id)).toEqual([1, 2]);
  });

  it('re-embebe todo al cambiar el modelo de embeddings', async () => {
    const previous = createFakeEmbedder({ model: 'modelo-anterior' });
    const index = createFakeVectorIndex({
      hashes: new Map(documents.map((doc) => [doc.id, hashFor(doc, previous)])),
    });

    const report = await syncVectorIndex({ documents, index, embedder: createFakeEmbedder() });

    expect(report.indexed).toBe(2);
  });

  it('elimina los puntos huérfanos', async () => {
    const embedder = createFakeEmbedder();
    const index = createFakeVectorIndex({
      hashes: new Map([
        [1, hashFor(documents[0], embedder)],
        [2, hashFor(documents[1], embedder)],
        [7, 'hash-huerfano'],
        [9, 'hash-huerfano'],
      ]),
    });

    const report = await syncVectorIndex({ documents, index, embedder });

    expect(report).toEqual({ indexed: 0, unchanged: 2, removed: 2 });
    expect(index.calls.removed).toEqual([7, 9]);
    expect([...index.points.keys()]).toEqual([1, 2]);
  });

  it('elimina todos los puntos cuando no quedan documentos', async () => {
    const index = createFakeVectorIndex({ hashes: new Map([[3, 'h']]) });

    const report = await syncVectorIndex({ documents: [], index, embedder: createFakeEmbedder() });

    expect(report).toEqual({ indexed: 0, unchanged: 0, removed: 1 });
    expect(index.points.size).toBe(0);
  });
});
