import { describe, expect, it } from 'vitest';
import { createLogger } from '../../../src/shared/logger.js';

function captureLogger() {
  const lines = [];
  const destination = { write: (line) => lines.push(JSON.parse(line)) };
  const logger = createLogger({ logLevel: 'debug', isDevelopment: false }, destination);
  return { logger, lines };
}

describe('createLogger', () => {
  it('oculta nombre, celular y dirección aunque lleguen anidados', () => {
    const { logger, lines } = captureLogger();

    logger.info(
      {
        phone: '987654321',
        customer: { fullName: 'Juan Pérez', phone: '987654321', address: 'Av. Los Olivos 123' },
        arguments: {
          customer_name: 'Juan Pérez',
          phone: '+51 987 654 321',
          address: 'Av. Los Olivos 123',
          items: [{ product_id: 1, quantity: 2 }],
        },
        trace: [{ arguments: { phone: '987654321', delivery_address: 'Jr. Lima 1' } }],
        order: { deliveryAddress: 'Jr. Lima 1', customerName: 'Juan Pérez' },
      },
      'Pedido',
    );

    const output = JSON.stringify(lines);
    expect(output).not.toMatch(/987|Juan|Olivos|Lima/);
    expect(lines[0].arguments).toEqual({
      customer_name: '[REDACTED]',
      phone: '[REDACTED]',
      address: '[REDACTED]',
      items: [{ product_id: 1, quantity: 2 }],
    });
  });

  it('sigue ocultando secretos y conserva los datos que no son personales', () => {
    const { logger, lines } = captureLogger();

    logger.info({ apiKey: 'sk-123', config: { password: 'x' }, orderCode: 'FE-ABC234' }, 'ok');

    expect(lines[0]).toMatchObject({
      apiKey: '[REDACTED]',
      config: { password: '[REDACTED]' },
      orderCode: 'FE-ABC234',
    });
  });
});
