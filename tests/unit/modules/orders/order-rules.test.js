import { describe, expect, it } from 'vitest';
import {
  MAX_ITEMS_PER_ORDER,
  MAX_QUANTITY_PER_ITEM,
  mergeOrderItems,
  normalizePeruvianPhone,
  parseOrderItems,
  parseOrderRequest,
} from '../../../../src/modules/orders/domain/order-rules.js';
import { ValidationError } from '../../../../src/shared/errors/index.js';

function captureError(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error('Se esperaba un error');
}

describe('normalizePeruvianPhone', () => {
  it.each([
    ['987654321', '987654321'],
    ['987 654 321', '987654321'],
    ['987-654-321', '987654321'],
    ['+51 987 654 321', '987654321'],
    ['+51987654321', '987654321'],
    ['51987654321', '987654321'],
    ['51 987-654-321', '987654321'],
    ['(+51) 987.654.321', '987654321'],
    ['  912345678  ', '912345678'],
  ])('normaliza "%s" a "%s"', (input, expected) => {
    expect(normalizePeruvianPhone(input)).toBe(expected);
  });

  it.each([
    ['87654321', 'ocho dígitos'],
    ['887654321', 'no empieza en 9'],
    ['9876543210', 'diez dígitos'],
    ['+52 987654321', 'prefijo de otro país'],
    ['519876543', 'nueve dígitos que empiezan en 51'],
    ['5198765432', 'prefijo 51 con un dígito de menos'],
    ['98765432a', 'contiene letras'],
    ['', 'vacío'],
    ['014567890', 'teléfono fijo de Lima'],
  ])('rechaza "%s" (%s)', (input) => {
    expect(normalizePeruvianPhone(input)).toBeNull();
  });

  it('rechaza valores que no son texto', () => {
    expect(normalizePeruvianPhone(987654321)).toBeNull();
    expect(normalizePeruvianPhone(null)).toBeNull();
  });
});

describe('mergeOrderItems', () => {
  it('fusiona los productos repetidos sumando cantidades y conserva el primer orden', () => {
    expect(
      mergeOrderItems([
        { productId: 5, quantity: 1 },
        { productId: 1, quantity: 2 },
        { productId: 5, quantity: 3 },
      ]),
    ).toEqual([
      { productId: 5, quantity: 4 },
      { productId: 1, quantity: 2 },
    ]);
  });
});

describe('parseOrderItems', () => {
  it('devuelve las líneas fusionadas', () => {
    expect(
      parseOrderItems([
        { productId: 1, quantity: 2 },
        { productId: 1, quantity: 1 },
      ]),
    ).toEqual([{ productId: 1, quantity: 3 }]);
  });

  it.each([
    ['una lista vacía', []],
    ['cantidad cero', [{ productId: 1, quantity: 0 }]],
    ['cantidad negativa', [{ productId: 1, quantity: -2 }]],
    ['cantidad decimal', [{ productId: 1, quantity: 1.5 }]],
    ['cantidad sobre el máximo', [{ productId: 1, quantity: MAX_QUANTITY_PER_ITEM + 1 }]],
    ['id no entero', [{ productId: 'uno', quantity: 1 }]],
    ['id cero', [{ productId: 0, quantity: 1 }]],
  ])('rechaza %s con un ValidationError', (_, items) => {
    expect(() => parseOrderItems(items)).toThrow(ValidationError);
  });

  it('valida el máximo por producto después de fusionar', () => {
    const half = Math.ceil(MAX_QUANTITY_PER_ITEM / 2) + 1;

    const err = captureError(() =>
      parseOrderItems([
        { productId: 1, quantity: half },
        { productId: 1, quantity: half },
      ]),
    );

    expect(err).toBeInstanceOf(ValidationError);
    expect(err.details[0].message).toMatch(/cantidad máxima por producto/);
  });

  it('limita la cantidad de productos distintos', () => {
    const items = Array.from({ length: MAX_ITEMS_PER_ORDER + 1 }, (_, index) => ({
      productId: index + 1,
      quantity: 1,
    }));

    expect(() => parseOrderItems(items)).toThrow(ValidationError);
    expect(parseOrderItems(items.slice(0, MAX_ITEMS_PER_ORDER))).toHaveLength(MAX_ITEMS_PER_ORDER);
  });
});

describe('parseOrderRequest', () => {
  const valid = {
    customerId: 1,
    conversationId: 2,
    customerName: '  Juan   Pérez ',
    phone: '+51 987 654 321',
    address: ' Av. Los Olivos 123,\nSan Martín de Porres ',
    items: [{ productId: 3, quantity: 2 }],
  };

  it('normaliza nombre, celular y dirección', () => {
    expect(parseOrderRequest(valid)).toEqual({
      customerId: 1,
      conversationId: 2,
      customerName: 'Juan Pérez',
      phone: '987654321',
      address: 'Av. Los Olivos 123, San Martín de Porres',
      items: [{ productId: 3, quantity: 2 }],
    });
  });

  it.each([
    ['un nombre muy corto', { customerName: 'Jo' }, 'customerName'],
    ['un nombre sin letras', { customerName: '12345' }, 'customerName'],
    ['una dirección muy corta', { address: 'Av. 1' }, 'address'],
    ['un celular inválido', { phone: '12345' }, 'phone'],
    ['sin conversación', { conversationId: undefined }, 'conversationId'],
  ])('rechaza %s indicando el campo', (_, change, path) => {
    const err = captureError(() => parseOrderRequest({ ...valid, ...change }));

    expect(err).toBeInstanceOf(ValidationError);
    expect(err.details.map((detail) => detail.path)).toContain(path);
  });

  it('no incluye los valores enviados en los mensajes de error', () => {
    const err = captureError(() =>
      parseOrderRequest({ ...valid, phone: '123-SECRETO', address: 'corta' }),
    );

    expect(JSON.stringify(err.details)).not.toMatch(/SECRETO|corta/);
  });
});
