const LOCALE = 'es-PE';

const partsFormatters = new Map();

// Intl separa "p. m." con espacios no separables; se usan espacios comunes en los textos.
function withPlainSpaces(text) {
  return text.replace(/[\u00a0\u202f]/g, ' ');
}

function partsFormatter(timeZone) {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

// Fecha de calendario sin zona horaria, como { year, month, day }.
function toUtcDate({ year, month, day }) {
  return new Date(Date.UTC(year, month - 1, day));
}

// Día de la semana de una fecha de calendario (0 = domingo).
export function weekdayOf(date) {
  return toUtcDate(date).getUTCDay();
}

export function addDays(date, days) {
  const result = toUtcDate(date);
  result.setUTCDate(result.getUTCDate() + days);
  return {
    year: result.getUTCFullYear(),
    month: result.getUTCMonth() + 1,
    day: result.getUTCDate(),
  };
}

export function isSameDate(a, b) {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

// Fecha, hora local y día de la semana de un instante en la zona horaria indicada.
export function getZonedDateTime(instant, timeZone) {
  const parts = {};
  for (const { type, value } of partsFormatter(timeZone).formatToParts(instant)) {
    if (type !== 'literal') parts[type] = Number(value);
  }
  const date = { year: parts.year, month: parts.month, day: parts.day };
  return { ...date, hour: parts.hour, minute: parts.minute, weekday: weekdayOf(date) };
}

// "jueves, 17 de diciembre de 2026, 3:45 p. m."
export function formatDateTime(instant, timeZone) {
  return withPlainSpaces(
    new Intl.DateTimeFormat(LOCALE, { timeZone, dateStyle: 'full', timeStyle: 'short' }).format(
      instant,
    ),
  );
}

// "viernes, 18 de diciembre"
export function formatCalendarDate(date) {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(toUtcDate(date));
}

// "8:00 a. m." a partir de los minutos transcurridos desde la medianoche.
export function formatTimeOfDay(minutes) {
  const instant = Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return withPlainSpaces(
    new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).format(
      instant,
    ),
  );
}
