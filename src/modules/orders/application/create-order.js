import { assessAvailability, describeUnavailableLines } from '../domain/availability.js';
import { generateOrderCode } from '../domain/order-code.js';
import { computeOrderContentHash } from '../domain/order-content-hash.js';
import {
  DuplicateOrderCodeError,
  DuplicateOrderContentError,
  InsufficientStockError,
} from '../domain/order-errors.js';
import { parseOrderRequest } from '../domain/order-rules.js';

const MAX_CODE_ATTEMPTS = 5;

function toOrderItems(lines) {
  return lines.map(({ productId, name, unitPriceCents, quantity, subtotalCents }) => ({
    productId,
    productName: name,
    unitPriceCents,
    quantity,
    subtotalCents,
  }));
}

/**
 * Registra un pedido en una transacción:
 * createOrder({ customerId, conversationId, customerName, phone, address, items }) → { order, created }.
 * Bloquea los productos, valida stock, lo descuenta, guarda el pedido con un snapshot de nombre y
 * precio, y actualiza el perfil del cliente. Si la conversación ya tiene un pedido con el mismo
 * contenido, lo devuelve con created = false sin descontar stock otra vez.
 *
 * runInTransaction(work) entrega a work los repositorios { products, orders, customers } ligados a
 * una misma transacción; orderRepository se usa fuera de ella.
 */
export function createCreateOrder({
  runInTransaction,
  orderRepository,
  logger,
  generateCode = generateOrderCode,
}) {
  async function insertWithUniqueCode(orders, order) {
    for (let attempt = 1; ; attempt += 1) {
      const code = generateCode();
      try {
        return await orders.insert({ ...order, code });
      } catch (err) {
        if (!(err instanceof DuplicateOrderCodeError) || attempt >= MAX_CODE_ATTEMPTS) throw err;
      }
    }
  }

  async function decrementStock(products, lines) {
    for (const { productId, quantity } of lines) {
      if (!(await products.decrementStock(productId, quantity))) {
        throw new Error(`No se pudo descontar el stock del producto ${productId}`);
      }
    }
  }

  async function register(tx, request, contentHash) {
    const products = await tx.products.findByIdsForUpdate(
      request.items.map((item) => item.productId),
    );

    // Con los productos ya bloqueados, un pedido idéntico confirmado en paralelo es visible aquí.
    const existing = await tx.orders.findByConversationAndContentHash(
      request.conversationId,
      contentHash,
    );
    if (existing) return { order: existing, created: false };

    const { lines, allAvailable, totalCents } = assessAvailability(request.items, products);
    if (!allAvailable) throw new InsufficientStockError(describeUnavailableLines(lines));

    // El cliente se bloquea antes de insertar para que dos pedidos suyos no se interbloqueen.
    await tx.customers.updateProfile(request.customerId, {
      fullName: request.customerName,
      phone: request.phone,
      address: request.address,
    });
    await decrementStock(tx.products, lines);

    const orderId = await insertWithUniqueCode(tx.orders, {
      customerId: request.customerId,
      conversationId: request.conversationId,
      customerName: request.customerName,
      phone: request.phone,
      deliveryAddress: request.address,
      totalCents,
      contentHash,
      items: toOrderItems(lines),
    });
    return { order: await tx.orders.findById(orderId), created: true };
  }

  return async function createOrder(input) {
    const request = parseOrderRequest(input);
    const contentHash = computeOrderContentHash(request);

    let outcome;
    try {
      outcome = await runInTransaction((tx) => register(tx, request, contentHash));
    } catch (err) {
      if (!(err instanceof DuplicateOrderContentError)) throw err;
      // Una solicitud idéntica se confirmó primero: se devuelve ese pedido.
      const existing = await orderRepository.findByConversationAndContentHash(
        request.conversationId,
        contentHash,
      );
      if (!existing) throw err;
      outcome = { order: existing, created: false };
    }

    logger.info(
      {
        orderId: outcome.order.id,
        orderCode: outcome.order.code,
        customerId: request.customerId,
        conversationId: request.conversationId,
        itemCount: outcome.order.items.length,
        totalCents: outcome.order.totalCents,
        created: outcome.created,
      },
      outcome.created ? 'Pedido registrado' : 'Pedido repetido: se devuelve el ya registrado',
    );
    return outcome;
  };
}
