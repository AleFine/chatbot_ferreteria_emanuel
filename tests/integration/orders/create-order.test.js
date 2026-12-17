import { afterAll, describe, expect, it } from 'vitest';
import { ORDER_CODE_PATTERN } from '../../../src/modules/orders/domain/order-code.js';
import { InsufficientStockError } from '../../../src/modules/orders/domain/order-errors.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { countRows, createTestPool } from '../helpers/database.js';
import {
  buildOrderUseCases,
  createCustomerWithConversation,
  deleteTestProducts,
  insertTestProduct,
  productStock,
} from '../helpers/orders.js';

const pool = createTestPool();
const { createOrder, checkAvailability, orderRepository } = buildOrderUseCases(pool);
const testProductIds = [];

async function product(options) {
  const id = await insertTestProduct(pool, options);
  testProductIds.push(id);
  return id;
}

function orderFor({ customer, conversation }, items, overrides = {}) {
  return {
    customerId: customer.id,
    conversationId: conversation.id,
    customerName: 'Ana Torres',
    phone: '+51 987 654 321',
    address: 'Av. Los Olivos 123, San Martín de Porres',
    items,
    ...overrides,
  };
}

afterAll(async () => {
  await deleteTestProducts(pool, testProductIds);
  await pool.end();
});

describe('checkAvailability con MySQL', () => {
  it('lee precio y stock vigentes y marca los productos inactivos o inexistentes', async () => {
    const cement = await product({ name: 'Cemento de prueba', price: '28.50', stock: 4 });
    const retired = await product({ isActive: false });

    const result = await checkAvailability([
      { productId: cement, quantity: 3 },
      { productId: retired, quantity: 1 },
      { productId: 4_000_000_000, quantity: 1 },
    ]);

    expect(result.allAvailable).toBe(false);
    expect(result.total).toBe('S/ 85.50');
    expect(
      result.items.map(({ productId, available, reason }) => [productId, available, reason]),
    ).toEqual([
      [cement, true, null],
      [retired, false, 'inactive'],
      [4_000_000_000, false, 'not_found'],
    ]);
    expect(await productStock(pool, cement)).toBe(4);
  });
});

describe('createOrder con MySQL', () => {
  it('registra un pedido de varios productos: descuenta stock, guarda el snapshot y actualiza el perfil', async () => {
    const cement = await product({ name: 'Cemento de prueba', price: '28.50', stock: 10 });
    const brush = await product({ name: 'Brocha de prueba', price: '8.50', stock: 5 });
    const session = await createCustomerWithConversation(pool);

    const { order, created } = await createOrder(
      orderFor(session, [
        { productId: cement, quantity: 2 },
        { productId: brush, quantity: 1 },
      ]),
    );

    expect(created).toBe(true);
    expect(order).toMatchObject({
      code: expect.stringMatching(ORDER_CODE_PATTERN),
      customerId: session.customer.id,
      conversationId: session.conversation.id,
      customerName: 'Ana Torres',
      phone: '987654321',
      deliveryAddress: 'Av. Los Olivos 123, San Martín de Porres',
      totalCents: 6550,
      status: 'pending',
      items: [
        {
          productId: cement,
          productName: 'Cemento de prueba',
          unitPriceCents: 2850,
          quantity: 2,
          subtotalCents: 5700,
        },
        {
          productId: brush,
          productName: 'Brocha de prueba',
          unitPriceCents: 850,
          quantity: 1,
          subtotalCents: 850,
        },
      ],
    });
    expect(await productStock(pool, cement)).toBe(8);
    expect(await productStock(pool, brush)).toBe(4);

    const profile = await createMysqlCustomerRepository(pool).findByChannelAndExternalId(
      'messenger',
      session.customer.externalId,
    );
    expect(profile).toMatchObject({
      fullName: 'Ana Torres',
      phone: '987654321',
      address: 'Av. Los Olivos 123, San Martín de Porres',
    });

    // El snapshot no cambia aunque el producto cambie después.
    await pool.execute('UPDATE products SET name = ?, price = ? WHERE id = ?', [
      'Cemento renombrado',
      '30.00',
      cement,
    ]);
    const stored = await orderRepository.findByCode(order.code);
    expect(stored.items[0]).toMatchObject({
      productName: 'Cemento de prueba',
      unitPriceCents: 2850,
    });
  });

  it('si un ítem no alcanza revierte todo: no descuenta stock, no crea filas ni cambia el perfil', async () => {
    const plenty = await product({ stock: 5 });
    const scarce = await product({ name: 'Llave de prueba', stock: 1 });
    const session = await createCustomerWithConversation(pool);

    const error = await createOrder(
      orderFor(session, [
        { productId: plenty, quantity: 2 },
        { productId: scarce, quantity: 3 },
      ]),
    ).catch((err) => err);

    expect(error).toBeInstanceOf(InsufficientStockError);
    expect(error.details.items).toEqual([
      {
        productId: scarce,
        name: 'Llave de prueba',
        requested: 3,
        maxAvailable: 1,
        reason: 'insufficient_stock',
      },
    ]);
    expect(await productStock(pool, plenty)).toBe(5);
    expect(await productStock(pool, scarce)).toBe(1);
    expect(await countRows(pool, 'orders', 'conversation_id = ?', [session.conversation.id])).toBe(
      0,
    );
    const [[customer]] = await pool.query('SELECT full_name, phone FROM customers WHERE id = ?', [
      session.customer.id,
    ]);
    expect(customer).toEqual({ full_name: null, phone: null });
  });

  it('si falla el registro después de descontar, la transacción devuelve el stock', async () => {
    const item = await product({ stock: 5 });
    const session = await createCustomerWithConversation(pool);
    const failing = buildOrderUseCases(pool, {
      wrapTransaction: (tx) => ({
        ...tx,
        orders: {
          ...tx.orders,
          insert: async () => {
            throw new Error('Fallo simulado al insertar el pedido');
          },
        },
      }),
    });

    await expect(
      failing.createOrder(orderFor(session, [{ productId: item, quantity: 2 }])),
    ).rejects.toThrow('Fallo simulado');

    expect(await productStock(pool, item)).toBe(5);
    const [[customer]] = await pool.query('SELECT full_name FROM customers WHERE id = ?', [
      session.customer.id,
    ]);
    expect(customer.full_name).toBeNull();
  });

  it('rechaza un producto inactivo sin registrar nada', async () => {
    const active = await product({ stock: 5 });
    const retired = await product({ name: 'Producto retirado', stock: 5, isActive: false });
    const session = await createCustomerWithConversation(pool);

    const error = await createOrder(
      orderFor(session, [
        { productId: active, quantity: 1 },
        { productId: retired, quantity: 1 },
      ]),
    ).catch((err) => err);

    expect(error).toBeInstanceOf(InsufficientStockError);
    expect(error.details.items).toEqual([
      {
        productId: retired,
        name: 'Producto retirado',
        requested: 1,
        maxAvailable: 0,
        reason: 'inactive',
      },
    ]);
    expect(await productStock(pool, active)).toBe(5);
    expect(await productStock(pool, retired)).toBe(5);
    expect(await countRows(pool, 'orders', 'conversation_id = ?', [session.conversation.id])).toBe(
      0,
    );
  });

  it('el mismo pedido dos veces devuelve el mismo código y descuenta una sola vez', async () => {
    const item = await product({ stock: 10 });
    const other = await product({ stock: 10 });
    const session = await createCustomerWithConversation(pool);

    const first = await createOrder(
      orderFor(session, [
        { productId: item, quantity: 2 },
        { productId: other, quantity: 1 },
      ]),
    );
    const repeated = await createOrder(
      orderFor(
        session,
        [
          { productId: other, quantity: 1 },
          { productId: item, quantity: 1 },
          { productId: item, quantity: 1 },
        ],
        { customerName: 'ana  torres', phone: '987-654-321' },
      ),
    );

    expect(first.created).toBe(true);
    expect(repeated.created).toBe(false);
    expect(repeated.order.code).toBe(first.order.code);
    expect(await productStock(pool, item)).toBe(8);
    expect(await productStock(pool, other)).toBe(9);
    expect(await countRows(pool, 'orders', 'conversation_id = ?', [session.conversation.id])).toBe(
      1,
    );
  });

  it('dos pedidos idénticos en paralelo devuelven el mismo pedido y descuentan una sola vez', async () => {
    const item = await product({ stock: 10 });
    const session = await createCustomerWithConversation(pool);
    const request = orderFor(session, [{ productId: item, quantity: 3 }]);

    const results = await Promise.all([createOrder(request), createOrder(request)]);

    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(new Set(results.map((result) => result.order.code)).size).toBe(1);
    expect(await productStock(pool, item)).toBe(7);
    expect(await countRows(pool, 'orders', 'conversation_id = ?', [session.conversation.id])).toBe(
      1,
    );
  });

  it('dos pedidos en paralelo por la última unidad: uno pasa y el otro recibe stock insuficiente', async () => {
    const lastUnit = await product({ name: 'Última unidad', stock: 1 });
    const sessions = await Promise.all([
      createCustomerWithConversation(pool),
      createCustomerWithConversation(pool),
    ]);

    const results = await Promise.allSettled(
      sessions.map((session) =>
        createOrder(orderFor(session, [{ productId: lastUnit, quantity: 1 }])),
      ),
    );

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(InsufficientStockError);
    expect(rejected[0].reason.details.items[0]).toMatchObject({ requested: 1, maxAvailable: 0 });
    expect(await productStock(pool, lastUnit)).toBe(0);
    expect(await countRows(pool, 'order_items', 'product_id = ?', [lastUnit])).toBe(1);
  });
});

describe('createMysqlOrderRepository con MySQL', () => {
  it('busca por código y por conversación, y pagina el listado con filtros', async () => {
    const item = await product({ stock: 20 });
    const session = await createCustomerWithConversation(pool);
    const codes = [];
    for (const quantity of [1, 2, 3]) {
      const { order } = await createOrder(orderFor(session, [{ productId: item, quantity }]));
      codes.push(order.code);
    }

    expect((await orderRepository.findByCode(codes[1])).items[0].quantity).toBe(2);
    expect(await orderRepository.findByCode('FE-NOEXIS')).toBeNull();
    expect(
      (await orderRepository.findByConversation(session.conversation.id)).map((o) => o.code),
    ).toEqual(codes);

    const firstPage = await orderRepository.list({ customerId: session.customer.id, limit: 2 });
    const secondPage = await orderRepository.list({
      customerId: session.customer.id,
      limit: 2,
      offset: 2,
    });
    expect(firstPage.total).toBe(3);
    expect(firstPage.orders.map((o) => o.code)).toEqual([codes[2], codes[1]]);
    expect(secondPage.orders.map((o) => o.code)).toEqual([codes[0]]);
    expect(secondPage.orders[0].items).toHaveLength(1);

    const cancelled = await orderRepository.list({
      customerId: session.customer.id,
      status: 'cancelled',
    });
    expect(cancelled).toEqual({ orders: [], total: 0 });
  });
});
