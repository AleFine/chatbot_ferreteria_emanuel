import { describe, expect, it } from 'vitest';
import { REDACTED, redactPersonalData } from '../../../../src/shared/privacy/personal-data.js';

describe('redactPersonalData', () => {
  it('oculta nombre, celular y dirección en camelCase y snake_case, a cualquier profundidad', () => {
    const args = {
      customer_name: 'Juan Pérez',
      phone: '987654321',
      address: 'Av. Los Olivos 123',
      items: [{ product_id: 1, quantity: 2 }],
      customer_confirmed: true,
      profile: { fullName: 'Juan Pérez', deliveryAddress: 'Av. Los Olivos 123' },
      history: [{ customerName: 'Juan', delivery_address: 'Jr. Lima 1', full_name: 'Juan' }],
    };

    expect(redactPersonalData(args)).toEqual({
      customer_name: REDACTED,
      phone: REDACTED,
      address: REDACTED,
      items: [{ product_id: 1, quantity: 2 }],
      customer_confirmed: true,
      profile: { fullName: REDACTED, deliveryAddress: REDACTED },
      history: [{ customerName: REDACTED, delivery_address: REDACTED, full_name: REDACTED }],
    });
  });

  it('no modifica el objeto original ni los datos que no son personales', () => {
    const args = { query: 'cemento', phone: '987654321' };

    const redacted = redactPersonalData(args);

    expect(args.phone).toBe('987654321');
    expect(redacted.query).toBe('cemento');
  });

  it('oculta por completo los argumentos que no se pudieron interpretar', () => {
    expect(redactPersonalData('{"phone":"987654321"')).toBe(REDACTED);
  });

  it('conserva los valores nulos y los tipos simples', () => {
    expect(redactPersonalData({ phone: null, count: 2 })).toEqual({ phone: null, count: 2 });
    expect(redactPersonalData(undefined)).toBeUndefined();
    expect(redactPersonalData(3)).toBe(3);
  });
});
