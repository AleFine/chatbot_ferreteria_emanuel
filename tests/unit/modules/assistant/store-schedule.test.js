import { describe, expect, it } from 'vitest';
import {
  easterSunday,
  getStoreStatus,
  holidayOn,
} from '../../../../src/modules/assistant/domain/store-schedule.js';

// Lima está en UTC-5 todo el año: las 8:00 locales son las 13:00 UTC.
function lima(localDateTime) {
  return new Date(`${localDateTime}:00-05:00`);
}

const OPENS = 8 * 60;
const CLOSES = 18 * 60;

describe('getStoreStatus', () => {
  it('abre a las 8:00 en punto de un día hábil', () => {
    expect(getStoreStatus(lima('2026-12-17T08:00'))).toEqual({
      isOpen: true,
      today: { year: 2026, month: 12, day: 17 },
      holiday: null,
      closesAt: CLOSES,
      nextOpening: null,
    });
  });

  it('antes de las 8:00 está cerrada y abre ese mismo día', () => {
    expect(getStoreStatus(lima('2026-12-17T07:59'))).toMatchObject({
      isOpen: false,
      holiday: null,
      nextOpening: { date: { year: 2026, month: 12, day: 17 }, opensAt: OPENS, daysAhead: 0 },
    });
  });

  it('sigue abierta a las 17:59 y cierra a las 18:00 en punto', () => {
    expect(getStoreStatus(lima('2026-12-17T17:59')).isOpen).toBe(true);
    expect(getStoreStatus(lima('2026-12-17T18:00'))).toMatchObject({
      isOpen: false,
      nextOpening: { date: { year: 2026, month: 12, day: 18 }, daysAhead: 1 },
    });
  });

  it('usa la fecha de Lima aunque en UTC ya sea el día siguiente', () => {
    const status = getStoreStatus(new Date('2026-12-18T04:30:00Z'));

    expect(status.today).toEqual({ year: 2026, month: 12, day: 17 });
    expect(status.nextOpening).toMatchObject({ date: { day: 18 }, daysAhead: 1 });
  });

  it('el sábado por la noche la próxima apertura es el lunes', () => {
    expect(getStoreStatus(lima('2026-12-19T18:30')).nextOpening).toEqual({
      date: { year: 2026, month: 12, day: 21 },
      opensAt: OPENS,
      daysAhead: 2,
    });
  });

  it('el domingo está cerrada todo el día', () => {
    const status = getStoreStatus(lima('2026-12-20T10:00'));

    expect(status).toMatchObject({ isOpen: false, holiday: null });
    expect(status.nextOpening.date).toEqual({ year: 2026, month: 12, day: 21 });
  });

  it('cierra en feriados y salta los feriados consecutivos', () => {
    const status = getStoreStatus(lima('2026-12-08T10:00'));

    expect(status).toMatchObject({ isOpen: false, holiday: 'Inmaculada Concepción' });
    expect(status.nextOpening).toMatchObject({ date: { day: 10 }, daysAhead: 2 });
  });

  it('un feriado en día hábil no abre aunque sea dentro del horario', () => {
    expect(getStoreStatus(lima('2026-12-25T12:00'))).toMatchObject({
      isOpen: false,
      holiday: 'Navidad',
      nextOpening: { date: { year: 2026, month: 12, day: 26 }, daysAhead: 1 },
    });
  });
});

describe('feriados', () => {
  it.each([
    [2025, { year: 2025, month: 4, day: 20 }],
    [2026, { year: 2026, month: 4, day: 5 }],
    [2027, { year: 2027, month: 3, day: 28 }],
  ])('calcula el domingo de Pascua de %i', (year, expected) => {
    expect(easterSunday(year)).toEqual(expected);
  });

  it.each([
    [{ year: 2026, month: 4, day: 2 }, 'Jueves Santo'],
    [{ year: 2026, month: 4, day: 3 }, 'Viernes Santo'],
    [{ year: 2026, month: 7, day: 28 }, 'Fiestas Patrias'],
    [{ year: 2026, month: 1, day: 1 }, 'Año Nuevo'],
    [{ year: 2026, month: 4, day: 4 }, null],
    [{ year: 2026, month: 12, day: 17 }, null],
  ])('holidayOn(%j) devuelve %j', (date, expected) => {
    expect(holidayOn(date)).toBe(expected);
  });
});
