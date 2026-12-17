import { describe, expect, it } from 'vitest';
import { centsToDecimal, decimalToCents, formatSoles } from '../../../src/shared/money.js';

describe('decimalToCents', () => {
  it.each([
    ['28.50', 2850],
    ['9.90', 990],
    ['189.00', 18900],
    ['0.07', 7],
    ['0.00', 0],
    ['12.5', 1250],
    ['45', 4500],
    ['-3.25', -325],
    [' 7.90 ', 790],
  ])('convierte %s en %i céntimos', (value, expected) => {
    expect(decimalToCents(value)).toBe(expected);
  });

  it('no produce cero negativo', () => {
    expect(Object.is(decimalToCents('-0.00'), 0)).toBe(true);
  });

  it.each([['28.505'], ['abc'], [''], ['1,50'], ['.50'], [28.5], [null], [undefined]])(
    'rechaza el valor %o',
    (value) => {
      expect(() => decimalToCents(value)).toThrow(TypeError);
    },
  );

  it('rechaza montos que exceden la precisión entera segura', () => {
    expect(() => decimalToCents('99999999999999999.99')).toThrow(RangeError);
  });
});

describe('centsToDecimal', () => {
  it.each([
    [2850, '28.50'],
    [990, '9.90'],
    [7, '0.07'],
    [0, '0.00'],
    [18900, '189.00'],
    [-325, '-3.25'],
  ])('convierte %i céntimos en %s', (cents, expected) => {
    expect(centsToDecimal(cents)).toBe(expected);
  });

  it('es la operación inversa de decimalToCents', () => {
    for (const value of ['28.50', '0.01', '1234567.89']) {
      expect(centsToDecimal(decimalToCents(value))).toBe(value);
    }
  });

  it.each([[28.5], ['2850'], [Number.NaN]])('rechaza el valor %o', (value) => {
    expect(() => centsToDecimal(value)).toThrow(TypeError);
  });
});

describe('formatSoles', () => {
  it('formatea céntimos como monto en soles', () => {
    expect(formatSoles(2850)).toBe('S/ 28.50');
    expect(formatSoles(5)).toBe('S/ 0.05');
  });
});
