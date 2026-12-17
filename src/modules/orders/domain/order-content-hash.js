import { createHash } from 'node:crypto';
import { mergeOrderItems, normalizeText } from './order-rules.js';

const HASH_VERSION = 1;

function canonicalText(value) {
  return normalizeText(value).toLocaleLowerCase('es-PE');
}

/**
 * Huella del contenido de un pedido: cliente, datos de entrega e ítems fusionados y ordenados por id.
 * No cambia con el orden de los ítems, las mayúsculas ni los espacios repetidos.
 * Espera el celular ya normalizado.
 */
export function computeOrderContentHash({ customerId, customerName, phone, address, items }) {
  const canonicalItems = mergeOrderItems(items)
    .sort((a, b) => a.productId - b.productId)
    .map(({ productId, quantity }) => [productId, quantity]);

  const canonical = JSON.stringify({
    v: HASH_VERSION,
    customerId,
    customerName: canonicalText(customerName),
    phone,
    address: canonicalText(address),
    items: canonicalItems,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
