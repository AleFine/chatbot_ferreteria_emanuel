import { describe, expect, it, vi } from 'vitest';
import { createListCatalog } from '../../../../src/modules/catalog/application/list-catalog.js';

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

describe('createListCatalog', () => {
  it('lee solo los productos activos de MySQL, sin el índice vectorial', async () => {
    const productRepository = { findAll: vi.fn(async () => []) };

    await createListCatalog({ productRepository })();

    expect(productRepository.findAll).toHaveBeenCalledWith({ onlyActive: true });
  });

  it('devuelve id, nombre, unidad, precio en céntimos y en texto, stock y disponibilidad', async () => {
    const productRepository = {
      findAll: async () => [
        product({ id: 2, name: 'Fierro Corrugado', priceCents: 3200, stock: 10 }),
        product({ id: 9, name: 'Guantes de Nitrilo', unit: 'par', priceCents: 1150, stock: 0 }),
      ],
    };

    const catalog = await createListCatalog({ productRepository })();

    expect(catalog).toEqual([
      {
        id: 2,
        name: 'Fierro Corrugado',
        unit: 'unidad',
        priceCents: 3200,
        price: 'S/ 32.00',
        stock: 10,
        inStock: true,
      },
      {
        id: 9,
        name: 'Guantes de Nitrilo',
        unit: 'par',
        priceCents: 1150,
        price: 'S/ 11.50',
        stock: 0,
        inStock: false,
      },
    ]);
  });
});
