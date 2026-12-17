import { describe, expect, it, vi } from 'vitest';
import { createCheckAvailabilityTool } from '../../../../../src/modules/assistant/tools/check-availability.tool.js';
import {
  CONFIRMATION_REQUIRED_CODE,
  createCreateOrderTool,
} from '../../../../../src/modules/assistant/tools/create-order.tool.js';
import { createToolRegistry } from '../../../../../src/modules/assistant/tools/tool-registry.js';
import { InsufficientStockError } from '../../../../../src/modules/orders/domain/order-errors.js';

const context = { customerId: 7, conversationId: 70 };

const availability = {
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
    {
      productId: 8,
      name: 'Llave',
      unit: 'unidad',
      unitPriceCents: 4600,
      unitPrice: 'S/ 46.00',
      quantity: 3,
      stock: 1,
      available: false,
      maxAvailable: 1,
      subtotalCents: null,
      subtotal: null,
      reason: 'insufficient_stock',
    },
  ],
  allAvailable: false,
  totalCents: 5700,
  total: 'S/ 57.00',
};

const order = {
  id: 3,
  code: 'FE-ABC234',
  status: 'pending',
  totalCents: 6550,
  items: [
    {
      productId: 1,
      productName: 'Cemento',
      unitPriceCents: 2850,
      quantity: 2,
      subtotalCents: 5700,
    },
    { productId: 5, productName: 'Brocha', unitPriceCents: 850, quantity: 1, subtotalCents: 850 },
  ],
};

const orderArgs = {
  customer_name: 'Juan Pérez',
  phone: '+51 987 654 321',
  address: 'Av. Los Olivos 123, San Martín de Porres',
  items: [
    { product_id: 1, quantity: 2 },
    { product_id: 5, quantity: 1 },
  ],
  customer_confirmed: true,
};

function invoke(tool, args) {
  return createToolRegistry([tool]).invoke(
    { name: tool.name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
    context,
  );
}

describe('check_availability', () => {
  it('convierte los argumentos y devuelve al modelo los montos en texto, sin céntimos', async () => {
    const checkAvailability = vi.fn(async () => availability);
    const tool = createCheckAvailabilityTool({ checkAvailability });

    const outcome = await invoke(tool, {
      items: [
        { product_id: 1, quantity: 2 },
        { product_id: 8, quantity: 3 },
      ],
    });

    expect(checkAvailability).toHaveBeenCalledWith([
      { productId: 1, quantity: 2 },
      { productId: 8, quantity: 3 },
    ]);
    expect(outcome.result).toEqual({
      allAvailable: false,
      items: [
        {
          productId: 1,
          name: 'Cemento',
          unit: 'bolsa',
          unitPrice: 'S/ 28.50',
          quantity: 2,
          stock: 10,
          available: true,
          maxAvailable: 10,
          subtotal: 'S/ 57.00',
        },
        {
          productId: 8,
          name: 'Llave',
          unit: 'unidad',
          unitPrice: 'S/ 46.00',
          quantity: 3,
          stock: 1,
          available: false,
          maxAvailable: 1,
          subtotal: null,
          reason: 'insufficient_stock',
        },
      ],
      total: 'S/ 57.00',
      note: expect.stringMatching(/maxAvailable/),
    });
    expect(JSON.stringify(outcome.result)).not.toMatch(/Cents/);
  });

  it.each([
    ['sin productos', { items: [] }],
    ['id como texto', { items: [{ product_id: '1', quantity: 1 }] }],
    ['cantidad cero', { items: [{ product_id: 1, quantity: 0 }] }],
    ['cantidad decimal', { items: [{ product_id: 1, quantity: 1.5 }] }],
    ['cantidad sobre el máximo', { items: [{ product_id: 1, quantity: 101 }] }],
    ['propiedades extra', { items: [{ product_id: 1, quantity: 1, price: 1 }] }],
    ['sin items', {}],
  ])('rechaza argumentos inválidos: %s', async (_, args) => {
    const checkAvailability = vi.fn();
    const tool = createCheckAvailabilityTool({ checkAvailability });

    const outcome = await invoke(tool, args);

    expect(outcome.error.code).toBe('INVALID_ARGUMENTS');
    expect(checkAvailability).not.toHaveBeenCalled();
  });

  it('resume los productos y el total conservando los ids', () => {
    const tool = createCheckAvailabilityTool({ checkAvailability: vi.fn() });
    const result = {
      allAvailable: false,
      items: availability.items,
      total: 'S/ 57.00',
    };

    expect(tool.summarize({}, result)).toBe(
      '#1 Cemento x2 = S/ 57.00; #8 Llave x3 no disponible (insufficient_stock, máximo 1) → total S/ 57.00 (solo suma lo disponible)',
    );
  });
});

describe('create_order', () => {
  it('registra el pedido con el cliente y la conversación del contexto y datos normalizados', async () => {
    const createOrder = vi.fn(async () => ({ order, created: true }));
    const tool = createCreateOrderTool({ createOrder });

    const outcome = await invoke(tool, orderArgs);

    expect(createOrder).toHaveBeenCalledWith({
      customerId: 7,
      conversationId: 70,
      customerName: 'Juan Pérez',
      phone: '987654321',
      address: 'Av. Los Olivos 123, San Martín de Porres',
      items: [
        { productId: 1, quantity: 2 },
        { productId: 5, quantity: 1 },
      ],
    });
    expect(outcome.result).toEqual({
      registered: true,
      alreadyRegistered: false,
      orderCode: 'FE-ABC234',
      status: 'pending',
      items: [
        { name: 'Cemento', quantity: 2, unitPrice: 'S/ 28.50', subtotal: 'S/ 57.00' },
        { name: 'Brocha', quantity: 1, unitPrice: 'S/ 8.50', subtotal: 'S/ 8.50' },
      ],
      total: 'S/ 65.50',
    });
  });

  it('rechaza como dato la llamada sin confirmación explícita y no registra nada', async () => {
    const createOrder = vi.fn();
    const tool = createCreateOrderTool({ createOrder });

    const outcome = await invoke(tool, { ...orderArgs, customer_confirmed: false });

    expect(outcome.error).toEqual({
      code: CONFIRMATION_REQUIRED_CODE,
      message: expect.stringMatching(/confirmación explícita/),
    });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it.each([
    ['un celular inválido', { phone: '12345' }, /phone/],
    ['un nombre muy corto', { customer_name: 'J' }, /customer_name/],
    ['una dirección muy corta', { address: 'Lima' }, /address/],
    ['sin customer_confirmed', { customer_confirmed: undefined }, /customer_confirmed/],
    ['customer_confirmed como texto', { customer_confirmed: 'sí' }, /customer_confirmed/],
    ['sin productos', { items: [] }, /items/],
    ['un cliente indicado por el modelo', { customer_id: 999 }, /customer_id/],
  ])('rechaza %s como INVALID_ARGUMENTS', async (_, change, field) => {
    const createOrder = vi.fn();
    const tool = createCreateOrderTool({ createOrder });

    const outcome = await invoke(tool, { ...orderArgs, ...change });

    expect(outcome.error.code).toBe('INVALID_ARGUMENTS');
    expect(outcome.error.message).toMatch(field);
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('devuelve INSUFFICIENT_STOCK con el detalle por ítem', async () => {
    const items = [
      { productId: 8, name: 'Llave', requested: 3, maxAvailable: 1, reason: 'insufficient_stock' },
    ];
    const tool = createCreateOrderTool({
      createOrder: async () => {
        throw new InsufficientStockError(items);
      },
    });

    const outcome = await invoke(tool, orderArgs);

    expect(outcome.error).toEqual({
      code: 'INSUFFICIENT_STOCK',
      message: 'No hay stock suficiente para registrar el pedido',
      details: { items },
    });
    expect(outcome.cause).toBeUndefined();
  });

  it('avisa cuando el pedido ya estaba registrado', async () => {
    const tool = createCreateOrderTool({ createOrder: async () => ({ order, created: false }) });

    const outcome = await invoke(tool, orderArgs);

    expect(outcome.result).toMatchObject({
      alreadyRegistered: true,
      orderCode: 'FE-ABC234',
      note: expect.stringMatching(/ya estaba registrado/),
    });
  });

  it('oculta al modelo los fallos inesperados', async () => {
    const tool = createCreateOrderTool({
      createOrder: async () => {
        throw new Error('Deadlock found when trying to get lock');
      },
    });

    const outcome = await invoke(tool, orderArgs);

    expect(outcome.error.code).toBe('TOOL_FAILED');
    expect(outcome.error.message).not.toMatch(/Deadlock/);
  });

  it('resume el pedido sin datos personales', () => {
    const tool = createCreateOrderTool({ createOrder: vi.fn() });
    const result = {
      registered: true,
      alreadyRegistered: false,
      orderCode: 'FE-ABC234',
      status: 'pending',
      items: [{ name: 'Cemento', quantity: 2, unitPrice: 'S/ 28.50', subtotal: 'S/ 57.00' }],
      total: 'S/ 57.00',
    };

    const summary = tool.summarize(orderArgs, result);

    expect(summary).toBe(
      'pedido FE-ABC234 registrado (estado pending), total S/ 57.00: Cemento x2',
    );
    expect(summary).not.toMatch(/Juan|987|Olivos/);
  });

  it('describe cuándo usarla, cuándo no y exige la confirmación como parámetro', () => {
    const tool = createCreateOrderTool({ createOrder: vi.fn() });

    expect(tool.description).toMatch(/Úsala solo cuando el último mensaje del cliente confirma/);
    expect(tool.description).toMatch(/No la uses/);
    expect(tool.parameters.required).toContain('customer_confirmed');
    expect(tool.parameters.properties.customer_confirmed.type).toBe('boolean');
    expect(tool.parameters.properties).not.toHaveProperty('customer_id');
    expect(tool.parameters.properties).not.toHaveProperty('conversation_id');
  });
});
