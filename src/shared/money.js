const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

// Convierte un DECIMAL en texto ('28.50') a céntimos enteros (2850) sin aritmética de coma flotante.
export function decimalToCents(value) {
  const match = typeof value === 'string' ? DECIMAL_PATTERN.exec(value.trim()) : null;
  if (!match) {
    throw new TypeError(`Monto decimal inválido: ${String(value)}`);
  }

  const [, sign, units, fraction = ''] = match;
  const cents = Number(`${units}${fraction.padEnd(2, '0')}`);
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Monto fuera de rango: ${value}`);
  }
  return sign === '-' && cents !== 0 ? -cents : cents;
}

// Convierte céntimos enteros (2850) a un DECIMAL en texto ('28.50').
export function centsToDecimal(cents) {
  if (!Number.isSafeInteger(cents)) {
    throw new TypeError(`Los céntimos deben ser un entero: ${String(cents)}`);
  }

  const digits = String(Math.abs(cents)).padStart(3, '0');
  const sign = cents < 0 ? '-' : '';
  return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function formatSoles(cents) {
  return `S/ ${centsToDecimal(cents)}`;
}
