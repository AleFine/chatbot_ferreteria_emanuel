import { describe, expect, it } from 'vitest';
import {
  buildProductText,
  createIndexProducts,
} from '../../../../src/modules/catalog/application/index-products.js';
import { createFakeEmbedder } from '../../helpers/fake-embedder.js';
import { createFakeVectorIndex } from '../../helpers/fake-vector-index.js';

const products = [
  {
    id: 7,
    sku: 'CIN-METRICA-5M',
    name: 'Cinta Métrica de 5 metros',
    description: 'Cinta de acero retráctil.',
    searchTerms: 'wincha, metro, algo para medir',
    unit: 'unidad',
    priceCents: 1700,
    stock: 8,
    isActive: true,
  },
];

function setup({ rows = products, hashes } = {}) {
  const embedder = createFakeEmbedder();
  const productIndex = createFakeVectorIndex({ hashes });
  const queries = [];
  const productRepository = {
    async findAll(options) {
      queries.push(options);
      return rows;
    },
  };
  const indexProducts = createIndexProducts({ productRepository, productIndex, embedder });
  return { productIndex, queries, indexProducts };
}

describe('buildProductText', () => {
  it('une nombre, descripción y términos de búsqueda', () => {
    expect(buildProductText(products[0])).toBe(
      'Cinta Métrica de 5 metros\nCinta de acero retráctil.\nwincha, metro, algo para medir',
    );
  });

  it('omite los términos de búsqueda vacíos', () => {
    expect(buildProductText({ ...products[0], searchTerms: '' })).toBe(
      'Cinta Métrica de 5 metros\nCinta de acero retráctil.',
    );
  });
});

describe('createIndexProducts', () => {
  it('indexa solo productos activos y sin precio ni stock en los campos', async () => {
    const { productIndex, queries, indexProducts } = setup();

    const report = await indexProducts();

    expect(report).toEqual({ indexed: 1, unchanged: 0, removed: 0 });
    expect(queries).toEqual([{ onlyActive: true }]);
    expect(productIndex.calls.upserted[0].fields).toEqual({ name: 'Cinta Métrica de 5 metros' });
  });

  it('no re-embebe un producto si solo cambian precio o stock', async () => {
    const first = setup();
    await first.indexProducts();

    const second = setup({
      rows: [{ ...products[0], priceCents: 1990, stock: 0 }],
      hashes: first.productIndex.points,
    });
    const report = await second.indexProducts();

    expect(report).toEqual({ indexed: 0, unchanged: 1, removed: 0 });
  });

  it('re-embebe un producto si cambian sus términos de búsqueda', async () => {
    const first = setup();
    await first.indexProducts();

    const second = setup({
      rows: [{ ...products[0], searchTerms: 'flexómetro' }],
      hashes: first.productIndex.points,
    });

    await expect(second.indexProducts()).resolves.toEqual({
      indexed: 1,
      unchanged: 0,
      removed: 0,
    });
  });

  it('elimina los productos que dejaron de estar activos', async () => {
    const first = setup();
    await first.indexProducts();

    const second = setup({ rows: [], hashes: first.productIndex.points });

    await expect(second.indexProducts()).resolves.toEqual({
      indexed: 0,
      unchanged: 0,
      removed: 1,
    });
    expect(second.productIndex.calls.removed).toEqual([7]);
  });
});
