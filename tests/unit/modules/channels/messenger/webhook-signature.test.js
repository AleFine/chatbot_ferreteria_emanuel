import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  isValidSignature,
  signPayload,
} from '../../../../../src/modules/channels/messenger/http/webhook-signature.js';

const APP_SECRET = 'app-secret-de-prueba';
// Meta firma el JSON con los caracteres no ASCII escapados, tal como llega en el cuerpo.
const RAW_BODY = Buffer.from('{"object":"page","entry":[{"text":"Hola, \\u00bfqu\\u00e9 tal?"}]}');

const hex = (body, secret = APP_SECRET) => createHmac('sha256', secret).update(body).digest('hex');

describe('signPayload', () => {
  it('genera sha256= seguido del HMAC-SHA256 en hexadecimal del cuerpo crudo', () => {
    expect(signPayload(RAW_BODY, APP_SECRET)).toBe(`sha256=${hex(RAW_BODY)}`);
  });
});

describe('isValidSignature', () => {
  it('acepta la firma correcta del cuerpo crudo', () => {
    expect(isValidSignature(RAW_BODY, `sha256=${hex(RAW_BODY)}`, APP_SECRET)).toBe(true);
  });

  it('acepta los dígitos hexadecimales en mayúsculas', () => {
    expect(isValidSignature(RAW_BODY, `sha256=${hex(RAW_BODY).toUpperCase()}`, APP_SECRET)).toBe(
      true,
    );
  });

  it.each([
    ['firmada con otro secreto', `sha256=${hex(RAW_BODY, 'otro-secreto')}`],
    ['de otro cuerpo', `sha256=${hex(Buffer.from('{"object":"page"}'))}`],
    ['truncada', `sha256=${hex(RAW_BODY).slice(0, 63)}`],
    ['con caracteres no hexadecimales', `sha256=${'z'.repeat(64)}`],
  ])('rechaza una firma %s', (_, header) => {
    expect(isValidSignature(RAW_BODY, header, APP_SECRET)).toBe(false);
  });

  it.each([undefined, null, ''])('rechaza la cabecera ausente (%j)', (header) => {
    expect(isValidSignature(RAW_BODY, header, APP_SECRET)).toBe(false);
  });

  it.each([
    ['sha1=', `sha1=${hex(RAW_BODY)}`],
    ['sin prefijo', hex(RAW_BODY)],
    ['con dos puntos en lugar de =', `sha256:${hex(RAW_BODY)}`],
  ])('rechaza el prefijo incorrecto: %s', (_, header) => {
    expect(isValidSignature(RAW_BODY, header, APP_SECRET)).toBe(false);
  });

  it('no coincide si el cuerpo se vuelve a serializar sin escapar los caracteres', () => {
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(RAW_BODY.toString('utf8'))));

    expect(isValidSignature(reserialized, `sha256=${hex(RAW_BODY)}`, APP_SECRET)).toBe(false);
  });
});
