import { describe, expect, it } from 'vitest';
import {
  DuplicateOrderCodeError,
  DuplicateOrderContentError,
} from '../../../../src/modules/orders/domain/order-errors.js';
import {
  createMysqlOrderRepository,
  mapOrderRow,
} from '../../../../src/modules/orders/infrastructure/mysql-order-repository.js';
import { createFakeExecutor } from '../../helpers/fake-executor.js';

const createdAt = new Date('2026-12-17T15:00:00.000Z');

const orderRow = {
  id: 3,
  code: 'FE-ABC234',
  customer_id: 7,
  conversation_id: 70,
  customer_name: 'Juan Pérez',
  phone: '987654321',
  delivery_address: 'Av. Los Olivos 123',
  total: '65.50',
  status: 'pending',
  created_at: createdAt,
  updated_at: createdAt,
};

const itemRow = {
  order_id: 3,
  product_id: 1,
  product_name: 'Cemento',
  unit_price: '28.50',
  quantity: 2,
  subtotal: '57.00',
};

function duplicateError(key) {
  return Object.assign(new Error(`Duplicate entry 'x' for key 'orders.${key}'`), {
    code: 'ER_DUP_ENTRY',
    sqlMessage: `Duplicate entry 'x' for key 'orders.${key}'`,
  });
}

const newOrder = {
  code: 'FE-ABC234',
  customerId: 7,
  conversationId: 70,
  customerName: 'Juan Pérez',
  phone: '987654321',
  deliveryAddress: 'Av. Los Olivos 123',
  totalCents: 6550,
  contentHash: 'a'.repeat(64),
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

describe('mapOrderRow', () => {
  it('convierte la fila y sus líneas con montos en céntimos', () => {
    expect(mapOrderRow(orderRow, [])).toEqual({
      id: 3,
      code: 'FE-ABC234',
      customerId: 7,
      conversationId: 70,
      customerName: 'Juan Pérez',
      phone: '987654321',
      deliveryAddress: 'Av. Los Olivos 123',
      totalCents: 6550,
      status: 'pending',
      createdAt,
      updatedAt: createdAt,
      items: [],
    });
  });
});

describe('createMysqlOrderRepository', () => {
  it('insert guarda el pedido y sus líneas con montos DECIMAL', async () => {
    const db = createFakeExecutor((sql) =>
      sql.startsWith('INSERT INTO orders') ? { insertId: 3 } : {},
    );

    const id = await createMysqlOrderRepository(db).insert(newOrder);

    expect(id).toBe(3);
    expect(db.calls[0].params).toEqual([
      'FE-ABC234',
      7,
      70,
      'Juan Pérez',
      '987654321',
      'Av. Los Olivos 123',
      '65.50',
      'a'.repeat(64),
    ]);
    expect(db.calls[1].sql).toMatch(
      /VALUES \(\?, \?, \?, \?, \?, \?\), \(\?, \?, \?, \?, \?, \?\)$/,
    );
    expect(db.calls[1].params).toEqual([
      3,
      1,
      'Cemento',
      '28.50',
      2,
      '57.00',
      3,
      5,
      'Brocha',
      '8.50',
      1,
      '8.50',
    ]);
  });

  it.each([
    ['uq_orders_code', DuplicateOrderCodeError],
    ['uq_orders_conversation_content_hash', DuplicateOrderContentError],
  ])('traduce el duplicado de %s a un error de dominio', async (key, ErrorClass) => {
    const db = createFakeExecutor(() => {
      throw duplicateError(key);
    });

    await expect(createMysqlOrderRepository(db).insert(newOrder)).rejects.toThrow(ErrorClass);
  });

  it('findByCode devuelve el pedido con sus líneas o null', async () => {
    const db = createFakeExecutor((sql) =>
      sql.includes('FROM order_items') ? [itemRow] : [orderRow],
    );

    const order = await createMysqlOrderRepository(db).findByCode('FE-ABC234');

    expect(order.items).toEqual([
      {
        productId: 1,
        productName: 'Cemento',
        unitPriceCents: 2850,
        quantity: 2,
        subtotalCents: 5700,
      },
    ]);
    expect(db.calls[0].params).toEqual(['FE-ABC234']);

    const empty = createFakeExecutor(() => []);
    await expect(createMysqlOrderRepository(empty).findByCode('FE-NOEXIS')).resolves.toBeNull();
    expect(empty.calls).toHaveLength(1);
  });

  it('list filtra, pagina del más reciente al más antiguo y devuelve el total', async () => {
    const db = createFakeExecutor((sql) => {
      if (sql.startsWith('SELECT COUNT(*)')) return [{ total: 41 }];
      return sql.includes('FROM order_items') ? [itemRow] : [orderRow];
    });

    const page = await createMysqlOrderRepository(db).list({
      status: 'pending',
      customerId: 7,
      limit: 20,
      offset: 40,
    });

    expect(page.total).toBe(41);
    expect(page.orders).toHaveLength(1);
    expect(db.calls[0].sql).toMatch(/WHERE status = \? AND customer_id = \?$/);
    expect(db.calls[1].sql).toMatch(/ORDER BY created_at DESC, id DESC LIMIT \? OFFSET \?$/);
    expect(db.calls[1].params).toEqual(['pending', 7, 20, 40]);
  });

  it.each([[{ limit: 0 }], [{ limit: 101 }], [{ offset: -1 }], [{ status: 'perdido' }]])(
    'list rechaza parámetros inválidos %o',
    async (options) => {
      const db = createFakeExecutor(() => []);

      await expect(createMysqlOrderRepository(db).list(options)).rejects.toThrow(RangeError);
      expect(db.calls).toHaveLength(0);
    },
  );
});
