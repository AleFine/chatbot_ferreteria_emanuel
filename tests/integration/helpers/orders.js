import { randomUUID } from 'node:crypto';
import { createCheckAvailability } from '../../../src/modules/orders/application/check-availability.js';
import { createCreateOrder } from '../../../src/modules/orders/application/create-order.js';
import { createMysqlOrderRepository } from '../../../src/modules/orders/infrastructure/mysql-order-repository.js';
import { createMysqlProductRepository } from '../../../src/modules/catalog/infrastructure/mysql-product-repository.js';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { withTransaction } from '../../../src/shared/db/transaction.js';
import { createFakeLogger } from '../../unit/helpers/fake-logger.js';
import { uniqueExternalId } from './database.js';

// Producto exclusivo de la prueba, para no alterar el stock ni la cantidad del catálogo inicial.
export async function insertTestProduct(
  db,
  { name, price = '10.00', stock = 10, isActive = true, unit = 'unidad' } = {},
) {
  const sku = `TEST-${randomUUID().replaceAll('-', '')}`;
  const [result] = await db.execute(
    `INSERT INTO products (sku, name, description, unit, price, stock, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      sku,
      name ?? `Producto de prueba ${sku.slice(5, 13)}`,
      'Producto creado por una prueba de integración.',
      unit,
      price,
      stock,
      isActive,
    ],
  );
  return result.insertId;
}

export async function productStock(db, id) {
  const [[row]] = await db.execute('SELECT stock FROM products WHERE id = ?', [id]);
  return row.stock;
}

// Elimina los pedidos que usan los productos de prueba y luego esos productos.
export async function deleteTestProducts(db, productIds) {
  if (productIds.length === 0) return;
  const placeholders = productIds.map(() => '?').join(', ');
  const [rows] = await db.query(
    `SELECT DISTINCT order_id FROM order_items WHERE product_id IN (${placeholders})`,
    productIds,
  );
  if (rows.length > 0) {
    await db.query(`DELETE FROM orders WHERE id IN (?)`, [rows.map((row) => row.order_id)]);
  }
  await db.query(`DELETE FROM products WHERE id IN (${placeholders})`, productIds);
}

// Cliente nuevo con una conversación activa.
export async function createCustomerWithConversation(db) {
  const { customer } = await createMysqlCustomerRepository(db).findOrCreate({
    channel: 'messenger',
    externalId: uniqueExternalId('psid'),
  });
  const conversation = await createMysqlConversationRepository(db).create(customer.id);
  return { customer, conversation };
}

// Casos de uso de pedidos sobre MySQL, compuestos igual que en el contenedor.
export function buildOrderUseCases(pool, { wrapTransaction = (tx) => tx } = {}) {
  const logger = createFakeLogger();
  const orderRepository = createMysqlOrderRepository(pool);
  const runInTransaction = (work) =>
    withTransaction(pool, (connection) =>
      work(
        wrapTransaction({
          products: createMysqlProductRepository(connection),
          orders: createMysqlOrderRepository(connection),
          customers: createMysqlCustomerRepository(connection),
        }),
      ),
    );

  return {
    logger,
    orderRepository,
    checkAvailability: createCheckAvailability({
      productRepository: createMysqlProductRepository(pool),
    }),
    createOrder: createCreateOrder({ runInTransaction, orderRepository, logger }),
  };
}
