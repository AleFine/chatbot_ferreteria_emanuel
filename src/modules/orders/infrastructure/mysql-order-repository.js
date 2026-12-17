import { isDuplicateKeyError } from '../../../shared/db/mysql.js';
import { centsToDecimal, decimalToCents } from '../../../shared/money.js';
import { DuplicateOrderCodeError, DuplicateOrderContentError } from '../domain/order-errors.js';
import { ORDER_STATUSES } from '../domain/order-rules.js';

const CODE_KEY = 'uq_orders_code';
const CONTENT_HASH_KEY = 'uq_orders_conversation_content_hash';

const ORDER_COLUMNS =
  'id, code, customer_id, conversation_id, customer_name, phone, delivery_address, total, status, created_at, updated_at';
const ITEM_COLUMNS = 'order_id, product_id, product_name, unit_price, quantity, subtotal';

export const MAX_PAGE_SIZE = 100;

export function mapOrderItemRow(row) {
  return {
    productId: row.product_id,
    productName: row.product_name,
    unitPriceCents: decimalToCents(row.unit_price),
    quantity: row.quantity,
    subtotalCents: decimalToCents(row.subtotal),
  };
}

export function mapOrderRow(row, items = []) {
  return {
    id: row.id,
    code: row.code,
    customerId: row.customer_id,
    conversationId: row.conversation_id,
    customerName: row.customer_name,
    phone: row.phone,
    deliveryAddress: row.delivery_address,
    totalCents: decimalToCents(row.total),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
  };
}

function assertPage({ limit, offset }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RangeError(`El límite debe ser un entero entre 1 y ${MAX_PAGE_SIZE}: ${limit}`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError(`El desplazamiento debe ser un entero no negativo: ${offset}`);
  }
}

// db puede ser el pool o una conexión con una transacción abierta.
export function createMysqlOrderRepository(db) {
  async function itemsByOrderId(orderIds) {
    const grouped = new Map(orderIds.map((id) => [id, []]));
    if (orderIds.length === 0) return grouped;

    const placeholders = orderIds.map(() => '?').join(', ');
    const [rows] = await db.execute(
      `SELECT ${ITEM_COLUMNS} FROM order_items WHERE order_id IN (${placeholders}) ORDER BY order_id, id`,
      orderIds,
    );
    for (const row of rows) grouped.get(row.order_id).push(mapOrderItemRow(row));
    return grouped;
  }

  async function selectOrders(whereClause, params, suffix = '') {
    const [rows] = await db.execute(
      `SELECT ${ORDER_COLUMNS} FROM orders WHERE ${whereClause} ${suffix}`,
      params,
    );
    const items = await itemsByOrderId(rows.map((row) => row.id));
    return rows.map((row) => mapOrderRow(row, items.get(row.id)));
  }

  async function selectOne(whereClause, params) {
    const [order] = await selectOrders(whereClause, params);
    return order ?? null;
  }

  // Inserta el pedido y sus líneas; debe ejecutarse dentro de una transacción. Devuelve el id.
  async function insert({
    code,
    customerId,
    conversationId,
    customerName,
    phone,
    deliveryAddress,
    totalCents,
    contentHash,
    items,
  }) {
    let result;
    try {
      [result] = await db.execute(
        `INSERT INTO orders
           (code, customer_id, conversation_id, customer_name, phone, delivery_address, total,
            content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          code,
          customerId,
          conversationId,
          customerName,
          phone,
          deliveryAddress,
          centsToDecimal(totalCents),
          contentHash,
        ],
      );
    } catch (err) {
      if (isDuplicateKeyError(err, CODE_KEY)) throw new DuplicateOrderCodeError({ cause: err });
      if (isDuplicateKeyError(err, CONTENT_HASH_KEY)) {
        throw new DuplicateOrderContentError({ cause: err });
      }
      throw err;
    }

    const orderId = result.insertId;
    const placeholders = items.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
    await db.execute(
      `INSERT INTO order_items
         (order_id, product_id, product_name, unit_price, quantity, subtotal)
       VALUES ${placeholders}`,
      items.flatMap((item) => [
        orderId,
        item.productId,
        item.productName,
        centsToDecimal(item.unitPriceCents),
        item.quantity,
        centsToDecimal(item.subtotalCents),
      ]),
    );
    return orderId;
  }

  function findById(id) {
    return selectOne('id = ?', [id]);
  }

  function findByCode(code) {
    return selectOne('code = ?', [code]);
  }

  // Pedidos de una conversación, del más antiguo al más reciente.
  function findByConversation(conversationId) {
    return selectOrders('conversation_id = ?', [conversationId], 'ORDER BY created_at, id');
  }

  function findByConversationAndContentHash(conversationId, contentHash) {
    return selectOne('conversation_id = ? AND content_hash = ?', [conversationId, contentHash]);
  }

  // Página de pedidos del más reciente al más antiguo, con filtros opcionales → { orders, total }.
  async function list({ status, customerId, limit = 20, offset = 0 } = {}) {
    assertPage({ limit, offset });
    if (status !== undefined && !ORDER_STATUSES.includes(status)) {
      throw new RangeError(`Estado de pedido desconocido: ${status}`);
    }

    const conditions = [];
    const params = [];
    if (status !== undefined) {
      conditions.push('status = ?');
      params.push(status);
    }
    if (customerId !== undefined) {
      conditions.push('customer_id = ?');
      params.push(customerId);
    }
    const where = conditions.length > 0 ? conditions.join(' AND ') : '1 = 1';

    const [[{ total }]] = await db.execute(
      `SELECT COUNT(*) AS total FROM orders WHERE ${where}`,
      params,
    );
    const orders = await selectOrders(
      where,
      [...params, limit, offset],
      'ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?',
    );
    return { orders, total: Number(total) };
  }

  return {
    insert,
    findById,
    findByCode,
    findByConversation,
    findByConversationAndContentHash,
    list,
  };
}
