function assertCents(value, label) {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} fuera de rango: ${String(value)}`);
  }
  return value;
}

// Subtotal de una línea en céntimos enteros.
export function lineSubtotalCents(unitPriceCents, quantity) {
  assertCents(unitPriceCents, 'Precio unitario');
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`Cantidad inválida: ${String(quantity)}`);
  }
  return assertCents(unitPriceCents * quantity, 'Subtotal');
}

// Suma de montos en céntimos enteros.
export function totalCents(amounts) {
  return amounts.reduce((total, amount) => assertCents(total + amount, 'Total'), 0);
}
