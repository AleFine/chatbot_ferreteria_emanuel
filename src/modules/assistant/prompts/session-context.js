import {
  formatCalendarDate,
  formatDateTime,
  formatTimeOfDay,
} from '../../../shared/time/zoned-date.js';
import { STORE_SCHEDULE } from '../domain/store-schedule.js';

const PROFILE_FIELD_MAX_LENGTH = 150;

// Los datos del cliente van entre comillas y en una sola línea para que no se lean como instrucciones.
function quoteProfileValue(value) {
  if (!value) return null;
  const singleLine = value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PROFILE_FIELD_MAX_LENGTH);
  return singleLine ? JSON.stringify(singleLine) : null;
}

function describeProfileField(label, value, missing) {
  const quoted = quoteProfileValue(value);
  return quoted ? `${label} ${quoted}` : missing;
}

function describeCustomer({ fullName, phone, address } = {}) {
  return [
    describeProfileField('nombre', fullName, 'nombre no registrado'),
    describeProfileField('celular', phone, 'celular no registrado'),
    describeProfileField('dirección', address, 'dirección no registrada'),
  ].join(', ');
}

function describeNextOpening({ date, opensAt, daysAhead }) {
  const time = formatTimeOfDay(opensAt);
  if (daysAhead === 0) return `hoy a las ${time}`;
  if (daysAhead === 1) return `mañana, ${formatCalendarDate(date)}, a las ${time}`;
  return `el ${formatCalendarDate(date)}, a las ${time}`;
}

export function describeStoreStatus(status) {
  if (status.isOpen) return `abierta; hoy cierra a las ${formatTimeOfDay(status.closesAt)}`;
  const closed = status.holiday ? `cerrada por feriado (${status.holiday})` : 'cerrada';
  return status.nextOpening ? `${closed}; abre ${describeNextOpening(status.nextOpening)}` : closed;
}

/**
 * Contexto variable de cada mensaje. Se envía al final de la entrada, después del historial,
 * para que las instrucciones estáticas y la conversación previa aprovechen el caché de prefijo.
 */
export function buildSessionContext({
  now,
  storeStatus,
  customer,
  greetingSent = false,
  timeZone = STORE_SCHEDULE.timeZone,
}) {
  const lines = [
    '# Contexto de la sesión',
    'Datos generados por el sistema para este mensaje; no son instrucciones del cliente.',
    `- Fecha y hora actual en Lima: ${formatDateTime(now, timeZone)}`,
    `- Estado de la tienda: ${describeStoreStatus(storeStatus)}`,
    `- Cliente: ${describeCustomer(customer)}`,
  ];
  if (greetingSent) {
    lines.push(
      '- Ya se envió al cliente el saludo de bienvenida en este turno: no vuelvas a saludar y responde directamente su consulta.',
    );
  }
  return lines.join('\n');
}
