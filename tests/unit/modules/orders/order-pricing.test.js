import { describe, expect, it } from 'vitest';
import { assessAvailability } from '../../../../src/modules/orders/domain/availability.js';
import {
  lineSubtotalCents,
  totalCents,
} from '../../../../src/modules/orders/domain/order-pricing.js';

describe('lineSubtotalCents', () => {
  it.each([
    [2850, 2, 5700],
    [990, 3, 2970],
    [790, 7, 5530],
    [1, 100, 100],
  ])('%i céntimos x %i = %i céntimos', (unitPriceCents, quantity, expected) => {
    expect(lineSubtotalCents(unitPriceCents, quantity)).toBe(expected);
  });

  it('evita los errores de coma flotante que daría operar en soles', () => {
    expect(9.9 * 3).not.toBe(29.7);
    expect(lineSubtotalCents(990, 3)).toBe(2970);
  });

  it('rechaza montos o cantidades que no son enteros seguros', () => {
    expect(() => lineSubtotalCents(28.5, 2)).toThrow(RangeError);
    expect(() => lineSubtotalCents(2850, 1.5)).toThrow(RangeError);
    expect(() => lineSubtotalCents(Number.MAX_SAFE_INTEGER, 2)).toThrow(RangeError);
  });
});

describe('totalCents', () => {
  it('suma los subtotales en céntimos', () => {
    expect(totalCents([5700, 850, 2970])).toBe(9520);
    expect(totalCents([])).toBe(0);
  });

  it('no acumula error al sumar muchos montos con decimales', () => {
    expect(totalCents(Array(10).fill(10))).toBe(100);
    expect(
      Array(10)
        .fill(0.1)
        .reduce((a, b) => a + b, 0),
    ).not.toBe(1);
  });
});

describe('assessAvailability', () => {
  const cement = {
    id: 1,
    name: 'Cemento',
    unit: 'bolsa',
    priceCents: 2850,
    stock: 10,
    isActive: true,
  };
  const brush = {
    id: 5,
    name: 'Brocha',
    unit: 'unidad',
    priceCents: 850,
    stock: 5,
    isActive: true,
  };
  const wrench = {
    id: 8,
    name: 'Llave',
    unit: 'unidad',
    priceCents: 4600,
    stock: 1,
    isActive: true,
  };
  const retired = { ...brush, id: 9, name: 'Retirado', isActive: false };

  it('calcula subtotales y total en céntimos cuando todo está disponible', () => {
    const result = assessAvailability(
      [
        { productId: 1, quantity: 2 },
        { productId: 5, quantity: 1 },
      ],
      [brush, cement],
    );

    expect(result.allAvailable).toBe(true);
    expect(result.totalCents).toBe(6550);
    expect(result.lines).toEqual([
      {
        productId: 1,
        name: 'Cemento',
        unit: 'bolsa',
        unitPriceCents: 2850,
        quantity: 2,
        stock: 10,
        available: true,
        maxAvailable: 10,
        subtotalCents: 5700,
        reason: null,
      },
      {
        productId: 5,
        name: 'Brocha',
        unit: 'unidad',
        unitPriceCents: 850,
        quantity: 1,
        stock: 5,
        available: true,
        maxAvailable: 5,
        subtotalCents: 850,
        reason: null,
      },
    ]);
  });

  it('marca stock insuficiente, inactivos e inexistentes y solo suma lo disponible', () => {
    const result = assessAvailability(
      [
        { productId: 1, quantity: 1 },
        { productId: 8, quantity: 3 },
        { productId: 9, quantity: 1 },
        { productId: 99, quantity: 1 },
      ],
      [cement, wrench, retired],
    );

    expect(result.allAvailable).toBe(false);
    expect(result.totalCents).toBe(2850);
    expect(result.lines.slice(1)).toEqual([
      expect.objectContaining({
        productId: 8,
        unitPriceCents: 4600,
        available: false,
        maxAvailable: 1,
        subtotalCents: null,
        reason: 'insufficient_stock',
      }),
      expect.objectContaining({
        productId: 9,
        name: 'Retirado',
        stock: 0,
        available: false,
        maxAvailable: 0,
        reason: 'inactive',
      }),
      expect.objectContaining({
        productId: 99,
        name: null,
        available: false,
        maxAvailable: 0,
        reason: 'not_found',
      }),
    ]);
  });

  it('limita maxAvailable al máximo por producto', () => {
    const result = assessAvailability(
      [{ productId: 1, quantity: 1 }],
      [{ ...cement, stock: 5000 }],
    );

    expect(result.lines[0].maxAvailable).toBe(100);
  });
});
