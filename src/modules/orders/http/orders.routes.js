import { Router } from 'express';
import { z } from 'zod';
import { NotFoundError } from '../../../shared/errors/index.js';
import {
  enumQuery,
  idSchema,
  paginated,
  paginationQuerySchema,
} from '../../../shared/http/validation.js';
import { formatSoles } from '../../../shared/money.js';
import { ORDER_CODE_PATTERN } from '../domain/order-code.js';
import { ORDER_STATUSES } from '../domain/order-rules.js';

const listQuerySchema = paginationQuerySchema.extend({
  status: enumQuery(ORDER_STATUSES).optional(),
  customerId: idSchema.optional(),
});

const codeParamsSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(ORDER_CODE_PATTERN, 'Debe ser un código de pedido como FE-7KQ3MX'),
});

function toOrderSummary(order) {
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    customerId: order.customerId,
    conversationId: order.conversationId,
    customerName: order.customerName,
    phone: order.phone,
    deliveryAddress: order.deliveryAddress,
    totalCents: order.totalCents,
    total: formatSoles(order.totalCents),
    itemCount: order.items.length,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function toOrderItemResponse({ productId, productName, unitPriceCents, quantity, subtotalCents }) {
  return {
    productId,
    productName,
    quantity,
    unitPriceCents,
    unitPrice: formatSoles(unitPriceCents),
    subtotalCents,
    subtotal: formatSoles(subtotalCents),
  };
}

function toOrderDetail(order) {
  return { ...toOrderSummary(order), items: order.items.map(toOrderItemResponse) };
}

// GET / con filtros status y customerId, paginado; GET /:code con sus ítems.
export function createOrdersRouter({ orders }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const { status, customerId, limit, offset } = listQuerySchema.parse(req.query);
    const page = await orders.list({ status, customerId, limit, offset });
    res.json(paginated(page.orders.map(toOrderSummary), { limit, offset, total: page.total }));
  });

  router.get('/:code', async (req, res) => {
    const { code } = codeParamsSchema.parse(req.params);
    const order = await orders.findByCode(code);
    if (!order) throw new NotFoundError(`No existe el pedido ${code}`);
    res.json({ data: toOrderDetail(order) });
  });

  return router;
}
