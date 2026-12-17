import { formatSoles } from '../../../shared/money.js';
import { assessAvailability } from '../domain/availability.js';
import { parseOrderItems } from '../domain/order-rules.js';

const formatOptional = (cents) => (cents === null ? null : formatSoles(cents));

function toAvailabilityItem(line) {
  return {
    ...line,
    unitPrice: formatOptional(line.unitPriceCents),
    subtotal: formatOptional(line.subtotalCents),
  };
}

/**
 * Verifica la disponibilidad de una lista [{ productId, quantity }] sin bloquear filas.
 * Los productos repetidos se fusionan. Devuelve los montos en céntimos y en texto:
 * { items: [{ productId, name, unit, unitPrice, quantity, stock, available, maxAvailable, subtotal,
 *   reason }], allAvailable, totalCents, total }.
 */
export function createCheckAvailability({ productRepository }) {
  return async function checkAvailability(rawItems) {
    const items = parseOrderItems(rawItems);
    const products = await productRepository.findByIds(items.map((item) => item.productId));
    const { lines, allAvailable, totalCents } = assessAvailability(items, products);

    return {
      items: lines.map(toAvailabilityItem),
      allAvailable,
      totalCents,
      total: formatSoles(totalCents),
    };
  };
}
