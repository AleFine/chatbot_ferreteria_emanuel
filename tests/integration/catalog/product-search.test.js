import { afterAll, describe, expect, it } from 'vitest';
import { createIndexProducts } from '../../../src/modules/catalog/application/index-products.js';
import { createSearchProducts } from '../../../src/modules/catalog/application/search-products.js';
import { createMysqlProductRepository } from '../../../src/modules/catalog/infrastructure/mysql-product-repository.js';
import { createQdrantProductIndex } from '../../../src/modules/catalog/infrastructure/qdrant-product-index.js';
import { createTestPool } from '../helpers/database.js';
import {
  createHashedEmbedder,
  createTestQdrantClient,
  deleteCollections,
  testCollectionPrefix,
} from '../helpers/vector.js';

const TAPE_SKU = 'CIN-METRICA-5M';
const TAPE_QUERY = 'Cinta Métrica de 5 metros';

const pool = createTestPool();
const client = createTestQdrantClient();
const embedder = createHashedEmbedder();
const productIndex = createQdrantProductIndex({
  client,
  dimensions: embedder.dimensions,
  collectionPrefix: testCollectionPrefix('catalog'),
});
const productRepository = createMysqlProductRepository(pool);
const indexProducts = createIndexProducts({ productRepository, productIndex, embedder });

function searchProductsWith(repository) {
  return createSearchProducts({
    embedder,
    productIndex,
    productRepository: repository,
    limit: 5,
    minScore: 0.3,
  });
}

// Ejecuta work con un repositorio ligado a una transacción que siempre se revierte.
async function withRolledBackTransaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    return await work(connection, createMysqlProductRepository(connection));
  } finally {
    await connection.rollback();
    connection.release();
  }
}

afterAll(async () => {
  await deleteCollections(client, [productIndex.collectionName]);
  await pool.end();
});

describe('búsqueda de productos', () => {
  it('indexa los productos activos sin precio ni stock en el payload', async () => {
    expect(await indexProducts()).toEqual({ indexed: 10, unchanged: 0, removed: 0 });

    const { points } = await client.scroll(productIndex.collectionName, {
      limit: 20,
      with_payload: true,
    });
    expect(points).toHaveLength(10);
    for (const point of points) {
      expect(Object.keys(point.payload).sort()).toEqual(['content_hash', 'name', 'product_id']);
      expect(point.payload.product_id).toBe(point.id);
    }
  });

  it('une los candidatos de Qdrant con el precio y stock vigentes en MySQL', async () => {
    const [current] = await searchProductsWith(productRepository)(TAPE_QUERY);
    expect(current).toMatchObject({
      sku: TAPE_SKU,
      priceCents: 1700,
      price: 'S/ 17.00',
      stock: 8,
      inStock: true,
      score: expect.any(Number),
    });

    await withRolledBackTransaction(async (connection, repository) => {
      await connection.execute('UPDATE products SET price = ?, stock = ? WHERE sku = ?', [
        '19.90',
        0,
        TAPE_SKU,
      ]);

      const [updated] = await searchProductsWith(repository)(TAPE_QUERY);

      expect(updated).toMatchObject({
        sku: TAPE_SKU,
        priceCents: 1990,
        price: 'S/ 19.90',
        stock: 0,
        inStock: false,
      });
    });
  });

  it('devuelve los resultados ordenados por score y sobre el umbral', async () => {
    const results = await searchProductsWith(productRepository)(TAPE_QUERY);
    const scores = results.map((result) => result.score);

    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(scores.every((score) => score >= 0.3)).toBe(true);
  });

  it('excluye los productos inactivos aunque sigan en Qdrant y el indexador los elimina', async () => {
    await withRolledBackTransaction(async (connection, repository) => {
      await connection.execute('UPDATE products SET is_active = FALSE WHERE sku = ?', [TAPE_SKU]);

      const results = await searchProductsWith(repository)(TAPE_QUERY);
      expect(results.map((result) => result.sku)).not.toContain(TAPE_SKU);

      const indexInTransaction = createIndexProducts({
        productRepository: repository,
        productIndex,
        embedder,
      });
      expect(await indexInTransaction()).toEqual({ indexed: 0, unchanged: 9, removed: 1 });
    });

    expect(await indexProducts()).toEqual({ indexed: 1, unchanged: 9, removed: 0 });
  });
});
