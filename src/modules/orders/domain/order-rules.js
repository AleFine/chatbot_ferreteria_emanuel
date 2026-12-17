import { z } from 'zod';
import { ValidationError } from '../../../shared/errors/index.js';

export const MAX_QUANTITY_PER_ITEM = 100;
export const MAX_ITEMS_PER_ORDER = 20;
export const MIN_CUSTOMER_NAME_LENGTH = 3;
export const MAX_CUSTOMER_NAME_LENGTH = 150;
export const MIN_ADDRESS_LENGTH = 8;
export const MAX_ADDRESS_LENGTH = 255;
// Mayor id de una columna INT UNSIGNED.
const MAX_PRODUCT_ID = 4_294_967_295;

export const ORDER_STATUSES = Object.freeze([
  'pending',
  'confirmed',
  'dispatched',
  'delivered',
  'cancelled',
]);

const PERUVIAN_MOBILE_PATTERN = /^9\d{8}$/;

// Celular peruano de 9 dígitos que empieza en 9, sin separadores ni prefijo +51 / 51; null si no es válido.
export function normalizePeruvianPhone(value) {
  if (typeof value !== 'string') return null;
  let digits = value.replace(/[\s\-.()]/g, '');
  if (digits.startsWith('+51')) digits = digits.slice(3);
  else if (/^51\d{9}$/.test(digits)) digits = digits.slice(2);
  return PERUVIAN_MOBILE_PATTERN.test(digits) ? digits : null;
}

// Una sola línea, sin espacios repetidos ni caracteres de control.
export function normalizeText(value) {
  return value
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const phoneSchema = z.string().transform((value, ctx) => {
  const phone = normalizePeruvianPhone(value);
  if (phone) return phone;
  ctx.addIssue({
    code: 'custom',
    message: 'El celular debe ser peruano: 9 dígitos que empiezan en 9, con o sin +51',
  });
  return z.NEVER;
});

export const customerNameSchema = z
  .string()
  .transform(normalizeText)
  .pipe(
    z
      .string()
      .min(
        MIN_CUSTOMER_NAME_LENGTH,
        `El nombre debe tener al menos ${MIN_CUSTOMER_NAME_LENGTH} caracteres`,
      )
      .max(
        MAX_CUSTOMER_NAME_LENGTH,
        `El nombre admite hasta ${MAX_CUSTOMER_NAME_LENGTH} caracteres`,
      )
      .regex(/\p{L}.*\p{L}/u, 'El nombre debe contener letras'),
  );

export const deliveryAddressSchema = z
  .string()
  .transform(normalizeText)
  .pipe(
    z
      .string()
      .min(MIN_ADDRESS_LENGTH, `La dirección debe tener al menos ${MIN_ADDRESS_LENGTH} caracteres`)
      .max(MAX_ADDRESS_LENGTH, `La dirección admite hasta ${MAX_ADDRESS_LENGTH} caracteres`)
      .regex(/\p{L}/u, 'La dirección debe contener letras'),
  );

export const productIdSchema = z
  .number()
  .int('El id de producto debe ser un entero')
  .positive('El id de producto debe ser positivo')
  .max(MAX_PRODUCT_ID, 'El id de producto no es válido');

export const quantitySchema = z
  .number()
  .int('La cantidad debe ser un número entero')
  .min(1, 'La cantidad mínima es 1')
  .max(MAX_QUANTITY_PER_ITEM, `La cantidad máxima por producto es ${MAX_QUANTITY_PER_ITEM}`);

// Une las líneas del mismo producto sumando cantidades; conserva el orden de la primera aparición.
export function mergeOrderItems(items) {
  const quantities = new Map();
  for (const { productId, quantity } of items) {
    quantities.set(productId, (quantities.get(productId) ?? 0) + quantity);
  }
  return [...quantities].map(([productId, quantity]) => ({ productId, quantity }));
}

const orderItemsSchema = z
  .array(z.object({ productId: productIdSchema, quantity: quantitySchema }))
  .min(1, 'El pedido debe tener al menos un producto')
  .transform(mergeOrderItems)
  .pipe(
    z
      .array(
        z.object({
          productId: z.number(),
          quantity: z
            .number()
            .max(
              MAX_QUANTITY_PER_ITEM,
              `La cantidad máxima por producto es ${MAX_QUANTITY_PER_ITEM}`,
            ),
        }),
      )
      .max(
        MAX_ITEMS_PER_ORDER,
        `El pedido admite hasta ${MAX_ITEMS_PER_ORDER} productos distintos`,
      ),
  );

export function describeValidationIssues(error) {
  return error.issues.map(({ path, message }) => ({ path: path.map(String).join('.'), message }));
}

function parseOrThrow(schema, value, message) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ValidationError(message, { details: describeValidationIssues(result.error) });
  }
  return result.data;
}

// Valida las líneas [{ productId, quantity }] y fusiona los productos repetidos.
export function parseOrderItems(items) {
  return parseOrThrow(orderItemsSchema, items, 'Los productos del pedido no son válidos');
}

const orderRequestSchema = z.object({
  customerId: z.number().int().positive(),
  conversationId: z.number().int().positive(),
  customerName: customerNameSchema,
  phone: phoneSchema,
  address: deliveryAddressSchema,
  items: orderItemsSchema,
});

// Valida y normaliza una solicitud de pedido completa.
export function parseOrderRequest(input) {
  return parseOrThrow(orderRequestSchema, input, 'Los datos del pedido no son válidos');
}
