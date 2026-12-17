import { lineSubtotalCents, totalCents } from './order-pricing.js';
import { MAX_QUANTITY_PER_ITEM } from './order-rules.js';

export const UNAVAILABLE_REASONS = Object.freeze({
  notFound: 'not_found',
  inactive: 'inactive',
  insufficientStock: 'insufficient_stock',
});

function unavailableLine(productId, quantity, product, reason) {
  return {
    productId,
    name: product?.name ?? null,
    unit: product?.unit ?? null,
    unitPriceCents: null,
    quantity,
    stock: 0,
    available: false,
    maxAvailable: 0,
    subtotalCents: null,
    reason,
  };
}

function assessLine({ productId, quantity }, product) {
  if (!product) return unavailableLine(productId, quantity, null, UNAVAILABLE_REASONS.notFound);
  if (!product.isActive) {
    return unavailableLine(productId, quantity, product, UNAVAILABLE_REASONS.inactive);
  }

  const available = quantity <= product.stock;
  return {
    productId,
    name: product.name,
    unit: product.unit,
    unitPriceCents: product.priceCents,
    quantity,
    stock: product.stock,
    available,
    maxAvailable: Math.min(product.stock, MAX_QUANTITY_PER_ITEM),
    subtotalCents: available ? lineSubtotalCents(product.priceCents, quantity) : null,
    reason: available ? null : UNAVAILABLE_REASONS.insufficientStock,
  };
}

/**
 * Evalúa cada línea [{ productId, quantity }] contra los productos vigentes.
 * Devuelve { lines, allAvailable, totalCents }; el total solo suma las líneas disponibles.
 */
export function assessAvailability(items, products) {
  const productsById = new Map(products.map((product) => [product.id, product]));
  const lines = items.map((item) => assessLine(item, productsById.get(item.productId)));
  const availableLines = lines.filter((line) => line.available);

  return {
    lines,
    allAvailable: availableLines.length === lines.length,
    totalCents: totalCents(availableLines.map((line) => line.subtotalCents)),
  };
}

// Detalle por ítem de las líneas que impiden registrar el pedido.
export function describeUnavailableLines(lines) {
  return lines
    .filter((line) => !line.available)
    .map(({ productId, name, quantity, maxAvailable, reason }) => ({
      productId,
      name,
      requested: quantity,
      maxAvailable,
      reason,
    }));
}
