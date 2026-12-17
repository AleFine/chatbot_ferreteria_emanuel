import { describe, expect, it } from 'vitest';
import { createSearchProducts } from '../../../../src/modules/catalog/application/search-products.js';
import { ValidationError } from '../../../../src/shared/errors/index.js';
import { createFakeEmbedder } from '../../helpers/fake-embedder.js';
import { createFakeVectorIndex } from '../../helpers/fake-vector-index.js';

function product(overrides) {
  return {
    id: 1,
    sku: 'SKU',
    name: 'Producto',
    description: 'Descripción',
    searchTerms: 'sinónimos',
    unit: 'unidad',
    priceCents: 1000,
    stock: 5,
    isActive: true,
    ...overrides,
  };
}

const tape = product({
  id: 7,
  sku: 'CIN-METRICA-5M',
  name: 'Cinta Métrica de 5 metros',
  description: 'Cinta de acero retráctil.',
  priceCents: 1700,
  stock: 8,
});
const bulb = product({ id: 10, sku: 'FOC-LED-12W-E27', name: 'Foco LED 12W', priceCents: 790 });

function setup({ candidates, products }) {
  const embedder = createFakeEmbedder();
  const productIndex = createFakeVectorIndex({ searchResults: candidates });
  const lookups = [];
  const productRepository = {
    async findByIds(ids) {
      lookups.push(ids);
      return products.filter((item) => ids.includes(item.id));
    },
  };
  const search = createSearchProducts({
    embedder,
    productIndex,
    productRepository,
    limit: 5,
    minScore: 0.35,
  });
  return { embedder, productIndex, lookups, search };
}

describe('createSearchProducts', () => {
  it('completa precio y stock desde MySQL y conserva el orden por score', async () => {
    const { embedder, productIndex, lookups, search } = setup({
      candidates: [
        { productId: 10, name: 'Foco LED 12W', score: 0.62 },
        { productId: 7, name: 'Cinta Métrica de 5 metros', score: 0.48 },
      ],
      products: [tape, bulb],
    });

    const results = await search(' algo   para medir ');

    expect(embedder.calls).toEqual([['algo para medir']]);
    expect(productIndex.calls.searches[0].options).toEqual({ limit: 5, minScore: 0.35 });
    expect(lookups).toEqual([[10, 7]]);
    expect(results).toEqual([
      {
        id: 10,
        sku: 'FOC-LED-12W-E27',
        name: 'Foco LED 12W',
        description: 'Descripción',
        unit: 'unidad',
        priceCents: 790,
        price: 'S/ 7.90',
        stock: 5,
        inStock: true,
        score: 0.62,
      },
      {
        id: 7,
        sku: 'CIN-METRICA-5M',
        name: 'Cinta Métrica de 5 metros',
        description: 'Cinta de acero retráctil.',
        unit: 'unidad',
        priceCents: 1700,
        price: 'S/ 17.00',
        stock: 8,
        inStock: true,
        score: 0.48,
      },
    ]);
  });

  it('excluye los productos inactivos o que ya no existen en MySQL', async () => {
    const { search } = setup({
      candidates: [
        { productId: 7, score: 0.7 },
        { productId: 99, score: 0.6 },
        { productId: 10, score: 0.5 },
      ],
      products: [tape, { ...bulb, isActive: false }],
    });

    const results = await search('cinta');

    expect(results.map((result) => result.id)).toEqual([7]);
  });

  it('marca inStock en false cuando no hay stock', async () => {
    const { search } = setup({
      candidates: [{ productId: 7, score: 0.7 }],
      products: [{ ...tape, stock: 0 }],
    });

    const [result] = await search('wincha');

    expect(result).toMatchObject({ stock: 0, inStock: false });
  });

  it('no consulta MySQL si no hay candidatos sobre el umbral', async () => {
    const { lookups, search } = setup({ candidates: [], products: [tape] });

    await expect(search('una laptop')).resolves.toEqual([]);
    expect(lookups).toEqual([]);
  });

  it('rechaza una consulta inválida sin llamar al embedder', async () => {
    const { embedder, search } = setup({ candidates: [], products: [] });

    await expect(search('')).rejects.toBeInstanceOf(ValidationError);
    expect(embedder.calls).toEqual([]);
  });
});
