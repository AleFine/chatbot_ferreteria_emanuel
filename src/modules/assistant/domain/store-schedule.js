import {
  addDays,
  getZonedDateTime,
  isSameDate,
  weekdayOf,
} from '../../../shared/time/zoned-date.js';

function hours(opensAt, closesAt) {
  const toMinutes = (time) => {
    const [hour, minute] = time.split(':').map(Number);
    return hour * 60 + minute;
  };
  return Object.freeze({ opensAt: toMinutes(opensAt), closesAt: toMinutes(closesAt) });
}

const WORKING_DAY = hours('08:00', '18:00');

// Lunes a sábado de 8:00 a. m. a 6:00 p. m.; cerrado domingos y feriados nacionales del Perú.
export const STORE_SCHEDULE = Object.freeze({
  timeZone: 'America/Lima',
  // Índice 0 = domingo; null indica que no se atiende.
  weeklyHours: Object.freeze([
    null,
    WORKING_DAY,
    WORKING_DAY,
    WORKING_DAY,
    WORKING_DAY,
    WORKING_DAY,
    WORKING_DAY,
  ]),
  holidays: Object.freeze([
    { month: 1, day: 1, name: 'Año Nuevo' },
    { month: 5, day: 1, name: 'Día del Trabajo' },
    { month: 6, day: 7, name: 'Batalla de Arica y Día de la Bandera' },
    { month: 6, day: 29, name: 'San Pedro y San Pablo' },
    { month: 7, day: 23, name: 'Día de la Fuerza Aérea del Perú' },
    { month: 7, day: 28, name: 'Fiestas Patrias' },
    { month: 7, day: 29, name: 'Fiestas Patrias' },
    { month: 8, day: 6, name: 'Batalla de Junín' },
    { month: 8, day: 30, name: 'Santa Rosa de Lima' },
    { month: 10, day: 8, name: 'Combate de Angamos' },
    { month: 11, day: 1, name: 'Día de Todos los Santos' },
    { month: 12, day: 8, name: 'Inmaculada Concepción' },
    { month: 12, day: 9, name: 'Batalla de Ayacucho' },
    { month: 12, day: 25, name: 'Navidad' },
  ]),
  // Feriados móviles, en días respecto del domingo de Pascua.
  easterHolidays: Object.freeze([
    { offset: -3, name: 'Jueves Santo' },
    { offset: -2, name: 'Viernes Santo' },
  ]),
});

// Hasta dónde se busca la próxima apertura.
const MAX_DAYS_AHEAD = 14;

// Domingo de Pascua del calendario gregoriano (algoritmo de Meeus/Jones/Butcher).
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { year, month, day };
}

// Nombre del feriado de una fecha de calendario o null si no lo es.
export function holidayOn(date, schedule = STORE_SCHEDULE) {
  const fixed = schedule.holidays.find(
    (holiday) => holiday.month === date.month && holiday.day === date.day,
  );
  if (fixed) return fixed.name;

  const easter = easterSunday(date.year);
  const movable = schedule.easterHolidays.find((holiday) =>
    isSameDate(addDays(easter, holiday.offset), date),
  );
  return movable?.name ?? null;
}

function openingHoursOn(date, schedule) {
  if (holidayOn(date, schedule)) return null;
  return schedule.weeklyHours[weekdayOf(date)];
}

function findNextOpening(today, minuteOfDay, schedule) {
  for (let daysAhead = 0; daysAhead <= MAX_DAYS_AHEAD; daysAhead += 1) {
    const date = addDays(today, daysAhead);
    const openingHours = openingHoursOn(date, schedule);
    if (!openingHours || (daysAhead === 0 && minuteOfDay >= openingHours.opensAt)) continue;
    return { date, opensAt: openingHours.opensAt, daysAhead };
  }
  return null;
}

/**
 * Estado de la tienda en un instante, según su hora local:
 * { isOpen, today, holiday, closesAt, nextOpening: { date, opensAt, daysAhead } | null }.
 * Los horarios se expresan en minutos desde la medianoche.
 */
export function getStoreStatus(instant, schedule = STORE_SCHEDULE) {
  const now = getZonedDateTime(instant, schedule.timeZone);
  const today = { year: now.year, month: now.month, day: now.day };
  const minuteOfDay = now.hour * 60 + now.minute;
  const todayHours = openingHoursOn(today, schedule);

  if (todayHours && minuteOfDay >= todayHours.opensAt && minuteOfDay < todayHours.closesAt) {
    return {
      isOpen: true,
      today,
      holiday: null,
      closesAt: todayHours.closesAt,
      nextOpening: null,
    };
  }

  return {
    isOpen: false,
    today,
    holiday: holidayOn(today, schedule),
    closesAt: null,
    nextOpening: findNextOpening(today, minuteOfDay, schedule),
  };
}
