import { describe, expect, it } from 'vitest';
import {
  generateOrderCode,
  ORDER_CODE_ALPHABET,
  ORDER_CODE_PATTERN,
} from '../../../../src/modules/orders/domain/order-code.js';

const fixedBytes = (values) => () => Buffer.from(values);

describe('generateOrderCode', () => {
  it('genera FE- seguido de 6 símbolos del alfabeto sin ambigüedades', () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateOrderCode()).toMatch(ORDER_CODE_PATTERN);
    }
  });

  it('usa un alfabeto de 32 símbolos sin 0, O, 1 ni I', () => {
    expect(ORDER_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ORDER_CODE_ALPHABET).size).toBe(32);
    expect(ORDER_CODE_ALPHABET).not.toMatch(/[0O1I]/);
  });

  it('convierte cada byte en un símbolo de forma determinista', () => {
    expect(generateOrderCode(fixedBytes([0, 1, 31, 32, 255, 100]))).toBe('FE-AB9A9E');
  });

  it('pide exactamente 6 bytes aleatorios', () => {
    const requested = [];
    generateOrderCode((size) => {
      requested.push(size);
      return Buffer.alloc(size);
    });

    expect(requested).toEqual([6]);
  });

  it('alcanza todos los símbolos del alfabeto', () => {
    const symbols = new Set();
    for (let start = 0; start < 32; start += 6) {
      const bytes = Array.from({ length: 6 }, (_, offset) => (start + offset) % 32);
      for (const symbol of generateOrderCode(fixedBytes(bytes)).slice(3)) symbols.add(symbol);
    }

    expect(symbols.size).toBe(32);
  });
});
