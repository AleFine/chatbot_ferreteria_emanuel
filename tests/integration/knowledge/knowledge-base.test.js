import { afterAll, describe, expect, it } from 'vitest';
import { createIndexFaqs } from '../../../src/modules/knowledge/application/index-faqs.js';
import { createSearchKnowledgeBase } from '../../../src/modules/knowledge/application/search-knowledge-base.js';
import { createMysqlFaqRepository } from '../../../src/modules/knowledge/infrastructure/mysql-faq-repository.js';
import { createQdrantFaqIndex } from '../../../src/modules/knowledge/infrastructure/qdrant-faq-index.js';
import { createTestPool } from '../helpers/database.js';
import {
  createHashedEmbedder,
  createTestQdrantClient,
  deleteCollections,
  testCollectionPrefix,
} from '../helpers/vector.js';

const pool = createTestPool();
const client = createTestQdrantClient();
const embedder = createHashedEmbedder();
const faqIndex = createQdrantFaqIndex({
  client,
  dimensions: embedder.dimensions,
  collectionPrefix: testCollectionPrefix('knowledge'),
});
const indexFaqs = createIndexFaqs({
  faqRepository: createMysqlFaqRepository(pool),
  faqIndex,
  embedder,
});

afterAll(async () => {
  await deleteCollections(client, [faqIndex.collectionName]);
  await pool.end();
});

describe('indexación de FAQ', () => {
  it('la primera ejecución crea la colección e indexa todas las FAQ', async () => {
    expect(await indexFaqs()).toEqual({ indexed: 11, unchanged: 0, removed: 0 });
    expect((await faqIndex.listContentHashes()).size).toBe(11);
  });

  it('una segunda ejecución no vuelve a embeber nada', async () => {
    expect(await indexFaqs()).toEqual({ indexed: 0, unchanged: 11, removed: 0 });
  });

  it('re-embebe solo la FAQ modificada en MySQL', async () => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute('UPDATE faqs SET answer = ? WHERE question = ?', [
        'Sí, hacemos entregas a domicilio.',
        '¿La ferretería ofrece servicio de entrega a domicilio?',
      ]);
      const indexInTransaction = createIndexFaqs({
        faqRepository: createMysqlFaqRepository(connection),
        faqIndex,
        embedder,
      });

      expect(await indexInTransaction()).toEqual({ indexed: 1, unchanged: 10, removed: 0 });
    } finally {
      await connection.rollback();
      connection.release();
    }

    expect(await indexFaqs()).toEqual({ indexed: 1, unchanged: 10, removed: 0 });
  });

  it('con force re-embebe todas las FAQ', async () => {
    expect(await indexFaqs({ force: true })).toEqual({ indexed: 11, unchanged: 0, removed: 0 });
  });

  it('elimina los puntos huérfanos que no existen en MySQL', async () => {
    const [vector] = await embedder.embed(['pregunta eliminada']);
    await faqIndex.upsert([
      {
        id: 999_999,
        vector,
        contentHash: 'hash-huerfano',
        fields: { category: 'hours', question: 'Pregunta eliminada', answer: 'Respuesta' },
      },
    ]);

    expect(await indexFaqs()).toEqual({ indexed: 0, unchanged: 11, removed: 1 });
    expect((await faqIndex.listContentHashes()).has(999_999)).toBe(false);
  });
});

describe('searchKnowledgeBase', () => {
  const searchKnowledgeBase = createSearchKnowledgeBase({
    embedder,
    faqIndex,
    limit: 3,
    minScore: 0.5,
  });

  it('devuelve primero la FAQ más parecida, con todos sus datos y score', async () => {
    const results = await searchKnowledgeBase('¿Atienden los domingos o feriados?');

    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(3);
    expect(results[0]).toEqual({
      faqId: expect.any(Number),
      category: 'hours',
      question: '¿Atienden los domingos o feriados?',
      answer: 'No atendemos domingos ni feriados.',
      score: expect.any(Number),
    });
    expect(results.every((result) => result.score >= 0.5)).toBe(true);
  });

  it('no devuelve FAQ por debajo del umbral', async () => {
    await expect(searchKnowledgeBase('xyzzy plugh quux')).resolves.toEqual([]);
  });
});
