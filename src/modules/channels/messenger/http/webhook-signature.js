import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'X-Hub-Signature-256';

const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/i;

function hmacSha256(rawBody, appSecret) {
  return createHmac('sha256', appSecret).update(rawBody).digest();
}

// Firma de Meta: 'sha256=' seguido del HMAC-SHA256 en hexadecimal del cuerpo crudo con el App Secret.
export function signPayload(rawBody, appSecret) {
  return `sha256=${hmacSha256(rawBody, appSecret).toString('hex')}`;
}

// Compara en tiempo constante; rechaza la cabecera ausente o con otro formato.
export function isValidSignature(rawBody, signatureHeader, appSecret) {
  const match =
    typeof signatureHeader === 'string' ? SIGNATURE_PATTERN.exec(signatureHeader.trim()) : null;
  if (!match) return false;
  return timingSafeEqual(Buffer.from(match[1], 'hex'), hmacSha256(rawBody, appSecret));
}
