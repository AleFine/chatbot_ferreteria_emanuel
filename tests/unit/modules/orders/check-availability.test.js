import { describe, expect, it, vi } from 'vitest';
import { createCheckAvailability } from '../../../../src/modules/orders/application/check-availability.js';
import { ValidationError } from '../../../../src/shared/errors/index.js';

const products = [
  { id: 1, name: 'Cemento', unit: 'bolsa', priceCents: 2850, stock: 10, isActive: true },
  { id: 8, name: 'Llave', unit: 'unidad', priceCents: 4600, stock: 1, isActive: true },
];

function setup() {
  const productRepository = {
    findByIds: vi.fn(async (ids) => products.filter((p) => ids.includes(p.id))),
  };
  return { productRepository, checkAvailability: createCheckAvailability({ productRepository }) };
}

describe('createCheckAvailability', () => {
  it('consulta una vez los productos fusionados y devuelve los montos en texto', async () => {
    const { productRepository, checkAvailability } = setup();

    const result = await checkAvailability([
      { productId: 1, quantity: 1 },
      { productId: 1, quantity: 1 },
    ]);

    expect(productRepository.findByIds).toHaveBeenCalledWith([1]);
    expect(result).toEqual({
      items: [
        {
          productId: 1,
          name: 'Cemento',
          unit: 'bolsa',
          unitPriceCents: 2850,
          unitPrice: 'S/ 28.50',
          quantity: 2,
          stock: 10,
          available: true,
          maxAvailable: 10,
          subtotalCents: 5700,
          subtotal: 'S/ 57.00',
          reason: null,
        },
      ],
      allAvailable: true,
      totalCents: 5700,
      total: 'S/ 57.00',
    });
  });

  it('informa los productos sin stock suficiente sin sumarlos al total', async () => {
    const { checkAvailability } = setup();

    const result = await checkAvailability([
      { productId: 1, quantity: 3 },
      { productId: 8, quantity: 2 },
    ]);

    expect(result.allAvailable).toBe(false);
    expect(result.total).toBe('S/ 85.50');
    expect(result.items[1]).toMatchObject({
      unitPrice: 'S/ 46.00',
      available: false,
      maxAvailable: 1,
      subtotal: null,
      reason: 'insufficient_stock',
    });
  });

  it('rechaza cantidades inválidas sin consultar la base de datos', async () => {
    const { productRepository, checkAvailability } = setup();

    await expect(checkAvailability([{ productId: 1, quantity: 0 }])).rejects.toThrow(
      ValidationError,
    );
    expect(productRepository.findByIds).not.toHaveBeenCalled();
  });
});
