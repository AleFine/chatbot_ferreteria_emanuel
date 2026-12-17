import { z } from 'zod';
import {
  MAX_ITEMS_PER_ORDER,
  MAX_QUANTITY_PER_ITEM,
  productIdSchema,
  quantitySchema,
} from '../../orders/domain/order-rules.js';

// Lista de productos compartida por check_availability y create_order.
export const ORDER_ITEMS_PARAMETER = Object.freeze({
  type: 'array',
  description: `Todos los productos del pedido, uno por línea (hasta ${MAX_ITEMS_PER_ORDER} distintos). No mandes solo el producto que cambió: manda la lista completa vigente.`,
  items: {
    type: 'object',
    properties: {
      product_id: {
        type: 'integer',
        description:
          'Id del producto tal como lo devolvió search_products en esta conversación. Nunca lo inventes.',
      },
      quantity: {
        type: 'integer',
        description: `Cantidad en la unidad de venta del producto (bolsas, unidades, galones), entre 1 y ${MAX_QUANTITY_PER_ITEM}.`,
      },
    },
    required: ['product_id', 'quantity'],
    additionalProperties: false,
  },
});

export const orderItemsArgSchema = z
  .array(z.strictObject({ product_id: productIdSchema, quantity: quantitySchema }))
  .min(1, 'Incluye al menos un producto')
  .max(MAX_ITEMS_PER_ORDER * 2, 'Hay demasiadas líneas de productos');

export function toOrderItems(items) {
  return items.map(({ product_id: productId, quantity }) => ({ productId, quantity }));
}
