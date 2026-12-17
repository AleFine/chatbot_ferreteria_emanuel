import { describe, expect, it } from 'vitest';
import { isGreetingOnly } from '../../../../src/modules/assistant/domain/greeting.js';

describe('isGreetingOnly', () => {
  it.each([
    'hola',
    'Hola',
    'HOLA!!',
    'holaa',
    'holaaaa 👋',
    '¡Hola!',
    'ola',
    'buenas',
    'Buenas!',
    'buenos días',
    'Buenos dias',
    'BUEN DÍA',
    'buenas tardes',
    'Buenas noches 🙂',
    'hola, buenas tardes',
    'Hola, ¿qué tal?',
    'hola como estas',
    'Hola Ferretería Emanuel',
    'holis',
    'hey',
    'saludos',
    'hellooo',
    '👋',
    '🙂🙂',
  ])('reconoce %j como un saludo', (text) => {
    expect(isGreetingOnly(text)).toBe(true);
  });

  it.each([
    'hola, ¿tienen cemento?',
    'Buenas, ¿abren el domingo?',
    'buenos días, quiero un taladro',
    '¿qué tal el taladro Truper?',
    'cemento',
    'gracias',
    'ok',
    '¿cuánto cuesta la wincha?',
    'hola 123',
  ])('no considera %j un saludo', (text) => {
    expect(isGreetingOnly(text)).toBe(false);
  });
});
