import { z } from 'zod';
import {
  ORDER_ITEMS_PARAMETER,
  orderItemsArgSchema,
  toOrderItems,
} from './order-items.parameter.js';

const PARTIAL_NOTE =
  'Hay productos que no se pueden pedir en esa cantidad y el total solo suma los disponibles. Ofrece la cantidad disponible (maxAvailable) o quitar el producto, y vuelve a verificar con la lista final.';

function toToolItem({
  productId,
  name,
  unit,
  unitPrice,
  quantity,
  stock,
  available,
  maxAvailable,
  subtotal,
  reason,
}) {
  return {
    productId,
    name,
    unit,
    unitPrice,
    quantity,
    stock,
    available,
    maxAvailable,
    subtotal,
    ...(reason && { reason }),
  };
}

function summarizeItem(item) {
  const label = `#${item.productId} ${item.name ?? 'producto desconocido'} x${item.quantity}`;
  if (item.available) return `${label} = ${item.subtotal}`;
  return `${label} no disponible (${item.reason}, máximo ${item.maxAvailable})`;
}

export function createCheckAvailabilityTool({ checkAvailability }) {
  return {
    name: 'check_availability',
    description: [
      'Verifica en la base de datos si hay stock para un pedido de uno o varios productos y calcula sus montos: devuelve por producto el precio unitario, si alcanza el stock, el máximo disponible (maxAvailable) y el subtotal, además del total.',
      'Úsala cuando el cliente quiera comprar o pedir productos, antes de presentar el resumen del pedido, y otra vez cada vez que agregue, quite o cambie productos o cantidades, siempre con la lista completa.',
      'Necesita los ids que devuelve search_products: si no los tienes, busca primero los productos.',
      'No la uses para consultas de precio o stock sin intención de compra (para eso está search_products) ni para registrar el pedido (para eso está create_order).',
      'Si un producto no está disponible, reason indica el motivo: insufficient_stock (no alcanza el stock), inactive (ya no se vende) o not_found (el id no existe: vuelve a buscar el producto).',
      'No reserva stock: se confirma al registrar el pedido.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: { items: ORDER_ITEMS_PARAMETER },
      required: ['items'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({ items: orderItemsArgSchema }),

    async execute({ items }) {
      const result = await checkAvailability(toOrderItems(items));
      return {
        allAvailable: result.allAvailable,
        items: result.items.map(toToolItem),
        total: result.total,
        ...(!result.allAvailable && { note: PARTIAL_NOTE }),
      };
    },

    summarize(_args, result) {
      if (!result?.items) return 'sin resultado';
      const items = result.items.map(summarizeItem).join('; ');
      const scope = result.allAvailable ? 'todo disponible' : 'solo suma lo disponible';
      return `${items} → total ${result.total} (${scope})`;
    },
  };
}
