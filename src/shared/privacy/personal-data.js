export const REDACTED = '[REDACTED]';

// Claves que contienen datos personales del cliente, en camelCase y snake_case.
export const PERSONAL_DATA_KEYS = Object.freeze([
  'customerName',
  'customer_name',
  'fullName',
  'full_name',
  'phone',
  'address',
  'deliveryAddress',
  'delivery_address',
]);

const personalDataKeys = new Set(PERSONAL_DATA_KEYS);

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}

// Copia profunda con los datos personales reemplazados; un texto sin estructura se oculta entero.
export function redactPersonalData(value) {
  if (typeof value === 'string') return REDACTED;
  return redactNested(value);
}

function redactNested(value) {
  if (Array.isArray(value)) return value.map(redactNested);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [
      key,
      personalDataKeys.has(key) && nested != null ? REDACTED : redactNested(nested),
    ]),
  );
}
