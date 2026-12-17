import { z } from 'zod';
import { formatSoles } from '../../../shared/money.js';
import { InsufficientStockError } from '../../orders/domain/order-errors.js';
import {
  customerNameSchema,
  deliveryAddressSchema,
  phoneSchema,
} from '../../orders/domain/order-rules.js';
import {
  ORDER_ITEMS_PARAMETER,
  orderItemsArgSchema,
  toOrderItems,
} from './order-items.parameter.js';
import { ToolRejectionError } from './tool-registry.js';

export const CONFIRMATION_REQUIRED_CODE = 'CUSTOMER_CONFIRMATION_REQUIRED';

const CONFIRMATION_REQUIRED_MESSAGE =
  'El pedido no se registró porque el cliente no lo confirmó. Muéstrale el resumen final (productos, cantidades, total, nombre, celular y dirección) y espera su confirmación explícita antes de volver a llamar a create_order.';

const ALREADY_REGISTERED_NOTE =
  'Este pedido ya estaba registrado con este código: no se creó otro ni se volvió a descontar stock.';

function toToolResult(order, created) {
  return {
    registered: true,
    alreadyRegistered: !created,
    orderCode: order.code,
    status: order.status,
    items: order.items.map(({ productName, quantity, unitPriceCents, subtotalCents }) => ({
      name: productName,
      quantity,
      unitPrice: formatSoles(unitPriceCents),
      subtotal: formatSoles(subtotalCents),
    })),
    total: formatSoles(order.totalCents),
    ...(!created && { note: ALREADY_REGISTERED_NOTE }),
  };
}

export function createCreateOrderTool({ createOrder }) {
  return {
    name: 'create_order',
    description: [
      'Registra el pedido final del cliente en la base de datos, descuenta el stock y devuelve el código del pedido, los productos, el total y el estado.',
      'Úsala solo cuando el último mensaje del cliente confirma de forma explícita ("sí", "confirmo", "dale") el resumen final que le mostraste con productos, cantidades, total, nombre, celular y dirección de entrega.',
      'No la uses para cotizar o verificar stock (para eso está check_availability), si falta algún dato de entrega, si el cliente aún no vio el resumen final o si dudó o pidió cambios: en esos casos responde sin llamarla.',
      'Si devuelve INSUFFICIENT_STOCK no se registró nada: explica qué producto no alcanza y ofrece ajustar la cantidad.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        customer_name: {
          type: 'string',
          description: 'Nombre completo del cliente, tal como lo confirmó.',
        },
        phone: {
          type: 'string',
          description:
            'Celular peruano del cliente tal como lo dio: 9 dígitos que empiezan en 9, con o sin +51.',
        },
        address: {
          type: 'string',
          description:
            'Dirección de entrega completa (calle o avenida, número y distrito), tal como la confirmó.',
        },
        items: ORDER_ITEMS_PARAMETER,
        customer_confirmed: {
          type: 'boolean',
          description:
            'true solo si el último mensaje del cliente confirma explícitamente el resumen final del pedido. Si no lo confirmó, no llames a esta herramienta.',
        },
      },
      required: ['customer_name', 'phone', 'address', 'items', 'customer_confirmed'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({
      customer_name: customerNameSchema,
      phone: phoneSchema,
      address: deliveryAddressSchema,
      items: orderItemsArgSchema,
      customer_confirmed: z.boolean(),
    }),

    // customerId y conversationId vienen del contexto del mensaje, nunca de los argumentos del modelo.
    async execute(args, { customerId, conversationId }) {
      if (!args.customer_confirmed) {
        throw new ToolRejectionError(CONFIRMATION_REQUIRED_CODE, CONFIRMATION_REQUIRED_MESSAGE);
      }

      try {
        const { order, created } = await createOrder({
          customerId,
          conversationId,
          customerName: args.customer_name,
          phone: args.phone,
          address: args.address,
          items: toOrderItems(args.items),
        });
        return toToolResult(order, created);
      } catch (err) {
        if (err instanceof InsufficientStockError) {
          throw new ToolRejectionError(err.code, err.message, err.details);
        }
        throw err;
      }
    },

    summarize(_args, result) {
      if (!result?.orderCode) return 'sin resultado';
      const items = result.items.map(({ name, quantity }) => `${name} x${quantity}`).join(', ');
      const state = result.alreadyRegistered ? 'ya estaba registrado' : 'registrado';
      return `pedido ${result.orderCode} ${state} (estado ${result.status}), total ${result.total}: ${items}`;
    },
  };
}
