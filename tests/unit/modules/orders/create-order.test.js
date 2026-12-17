import { describe, expect, it, vi } from 'vitest';
import { createCreateOrder } from '../../../../src/modules/orders/application/create-order.js';
import {
  DuplicateOrderCodeError,
  DuplicateOrderContentError,
  InsufficientStockError,
} from '../../../../src/modules/orders/domain/order-errors.js';
import { ValidationError } from '../../../../src/shared/errors/index.js';
import { createFakeLogger } from '../../helpers/fake-logger.js';

const cement = {
  id: 1,
  name: 'Cemento',
  unit: 'bolsa',
  priceCents: 2850,
  stock: 10,
  isActive: true,
};
const brush = { id: 5, name: 'Brocha', unit: 'unidad', priceCents: 850, stock: 5, isActive: true };

const request = {
  customerId: 7,
  conversationId: 70,
  customerName: 'Juan Pérez',
  phone: '+51 987 654 321',
  address: 'Av. Los Olivos 123, San Martín de Porres',
  items: [
    { productId: 5, quantity: 1 },
    { productId: 1, quantity: 2 },
  ],
};

function storedOrder(id, insert) {
  return {
    id,
    code: insert.code,
    status: 'pending',
    totalCents: insert.totalCents,
    items: insert.items,
  };
}

function setup({
  products = [cement, brush],
  existingInTransaction = null,
  insertErrors = [],
  existingAfterConflict = null,
  codes = ['FE-AAAAAA', 'FE-BBBBBB', 'FE-CCCCCC', 'FE-DDDDDD', 'FE-EEEEEE', 'FE-FFFFFF'],
} = {}) {
  const calls = { locked: [], decrements: [], inserts: [], profiles: [] };
  const tx = {
    products: {
      async findByIdsForUpdate(ids) {
        calls.locked.push(ids);
        return products.filter((product) => ids.includes(product.id));
      },
      async decrementStock(id, quantity) {
        calls.decrements.push([id, quantity]);
        return true;
      },
    },
    orders: {
      findByConversationAndContentHash: vi.fn(async () => existingInTransaction),
      async insert(order) {
        calls.inserts.push(order);
        const error = insertErrors.shift();
        if (error) throw error;
        return 99;
      },
      async findById(id) {
        return storedOrder(id, calls.inserts.at(-1));
      },
    },
    customers: {
      async updateProfile(id, profile) {
        calls.profiles.push([id, profile]);
      },
    },
  };
  const orderRepository = {
    findByConversationAndContentHash: vi.fn(async () => existingAfterConflict),
  };
  const runInTransaction = vi.fn(async (work) => work(tx));
  const logger = createFakeLogger();
  const queue = [...codes];
  const createOrder = createCreateOrder({
    runInTransaction,
    orderRepository,
    logger,
    generateCode: () => queue.shift(),
  });
  return { calls, tx, orderRepository, runInTransaction, logger, createOrder };
}

describe('createCreateOrder', () => {
  it('bloquea, valida, actualiza el perfil, descuenta stock y guarda un snapshot con montos del servidor', async () => {
    const { calls, createOrder } = setup();

    const { order, created } = await createOrder(request);

    expect(created).toBe(true);
    expect(order).toMatchObject({ id: 99, code: 'FE-AAAAAA', totalCents: 6550 });
    expect(calls.locked).toEqual([[5, 1]]);
    expect(calls.profiles).toEqual([
      [
        7,
        {
          fullName: 'Juan Pérez',
          phone: '987654321',
          address: 'Av. Los Olivos 123, San Martín de Porres',
        },
      ],
    ]);
    expect(calls.decrements).toEqual([
      [5, 1],
      [1, 2],
    ]);
    expect(calls.inserts[0]).toEqual({
      code: 'FE-AAAAAA',
      customerId: 7,
      conversationId: 70,
      customerName: 'Juan Pérez',
      phone: '987654321',
      deliveryAddress: 'Av. Los Olivos 123, San Martín de Porres',
      totalCents: 6550,
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      items: [
        {
          productId: 5,
          productName: 'Brocha',
          unitPriceCents: 850,
          quantity: 1,
          subtotalCents: 850,
        },
        {
          productId: 1,
          productName: 'Cemento',
          unitPriceCents: 2850,
          quantity: 2,
          subtotalCents: 5700,
        },
      ],
    });
  });

  it('reintenta con otro código si el generado ya existe', async () => {
    const { calls, createOrder } = setup({ insertErrors: [new DuplicateOrderCodeError()] });

    const { order } = await createOrder(request);

    expect(calls.inserts.map((insert) => insert.code)).toEqual(['FE-AAAAAA', 'FE-BBBBBB']);
    expect(order.code).toBe('FE-BBBBBB');
  });

  it('se rinde tras varios códigos repetidos seguidos', async () => {
    const { createOrder } = setup({
      insertErrors: Array.from({ length: 5 }, () => new DuplicateOrderCodeError()),
    });

    await expect(createOrder(request)).rejects.toThrow(DuplicateOrderCodeError);
  });

  it('devuelve el pedido existente con el mismo contenido sin descontar stock', async () => {
    const existing = { id: 50, code: 'FE-ZZZZZZ', totalCents: 6550, items: [] };
    const { calls, tx, createOrder } = setup({ existingInTransaction: existing });

    const outcome = await createOrder(request);

    expect(outcome).toEqual({ order: existing, created: false });
    expect(tx.orders.findByConversationAndContentHash).toHaveBeenCalledWith(
      70,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
    expect(calls.decrements).toEqual([]);
    expect(calls.inserts).toEqual([]);
    expect(calls.profiles).toEqual([]);
  });

  it('si otra solicitud idéntica gana la carrera (ER_DUP_ENTRY) devuelve el pedido de esa solicitud', async () => {
    const winner = { id: 51, code: 'FE-WWWWWW', totalCents: 6550, items: [] };
    const { orderRepository, createOrder } = setup({
      insertErrors: [new DuplicateOrderContentError()],
      existingAfterConflict: winner,
    });

    const outcome = await createOrder(request);

    expect(outcome).toEqual({ order: winner, created: false });
    expect(orderRepository.findByConversationAndContentHash).toHaveBeenCalledTimes(1);
  });

  it('lanza InsufficientStockError con el detalle por ítem y no modifica nada', async () => {
    const { calls, createOrder } = setup({ products: [{ ...cement, stock: 1 }] });

    const error = await createOrder(request).catch((err) => err);

    expect(error).toBeInstanceOf(InsufficientStockError);
    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(error.details.items).toEqual([
      { productId: 5, name: null, requested: 1, maxAvailable: 0, reason: 'not_found' },
      {
        productId: 1,
        name: 'Cemento',
        requested: 2,
        maxAvailable: 1,
        reason: 'insufficient_stock',
      },
    ]);
    expect(calls.decrements).toEqual([]);
    expect(calls.inserts).toEqual([]);
    expect(calls.profiles).toEqual([]);
  });

  it('valida los datos antes de abrir la transacción', async () => {
    const { runInTransaction, createOrder } = setup();

    await expect(createOrder({ ...request, phone: '12345' })).rejects.toThrow(ValidationError);
    expect(runInTransaction).not.toHaveBeenCalled();
  });

  it('registra el pedido en el log sin datos personales', async () => {
    const { logger, createOrder } = setup();

    await createOrder(request);

    expect(logger.info).toHaveBeenCalledWith(
      {
        orderId: 99,
        orderCode: 'FE-AAAAAA',
        customerId: 7,
        conversationId: 70,
        itemCount: 2,
        totalCents: 6550,
        created: true,
      },
      'Pedido registrado',
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(/Juan|987654321|Olivos/);
  });
});
