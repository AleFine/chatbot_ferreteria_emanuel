import { describe, expect, it } from 'vitest';
import { computeOrderContentHash } from '../../../../src/modules/orders/domain/order-content-hash.js';

const base = {
  customerId: 7,
  customerName: 'Juan Pérez',
  phone: '987654321',
  address: 'Av. Los Olivos 123, San Martín de Porres',
  items: [
    { productId: 1, quantity: 2 },
    { productId: 5, quantity: 1 },
  ],
};

const hashOf = (change = {}) => computeOrderContentHash({ ...base, ...change });

describe('computeOrderContentHash', () => {
  it('devuelve un SHA-256 en hexadecimal de 64 caracteres', () => {
    expect(hashOf()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('no cambia con el orden de los ítems', () => {
    expect(
      hashOf({
        items: [
          { productId: 5, quantity: 1 },
          { productId: 1, quantity: 2 },
        ],
      }),
    ).toBe(hashOf());
  });

  it('trata igual un producto repetido que su cantidad sumada', () => {
    expect(
      hashOf({
        items: [
          { productId: 1, quantity: 1 },
          { productId: 5, quantity: 1 },
          { productId: 1, quantity: 1 },
        ],
      }),
    ).toBe(hashOf());
  });

  it('ignora mayúsculas y espacios repetidos en el nombre y la dirección', () => {
    expect(
      hashOf({
        customerName: '  JUAN   pérez ',
        address: 'av. los olivos 123,  san martín de porres',
      }),
    ).toBe(hashOf());
  });

  it.each([
    [
      'otra cantidad',
      {
        items: [
          { productId: 1, quantity: 3 },
          { productId: 5, quantity: 1 },
        ],
      },
    ],
    [
      'otro producto',
      {
        items: [
          { productId: 1, quantity: 2 },
          { productId: 6, quantity: 1 },
        ],
      },
    ],
    ['otro cliente', { customerId: 8 }],
    ['otro celular', { phone: '912345678' }],
    ['otra dirección', { address: 'Jr. Lima 456, Cercado de Lima' }],
    ['otro nombre', { customerName: 'Ana Pérez' }],
  ])('cambia con %s', (_, change) => {
    expect(hashOf(change)).not.toBe(hashOf());
  });
});
