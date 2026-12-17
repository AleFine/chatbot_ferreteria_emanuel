import { AppError, ConflictError } from '../../../shared/errors/index.js';

// Uno o más productos no se pueden vender en la cantidad pedida; details.items trae el detalle por ítem.
export class InsufficientStockError extends ConflictError {
  constructor(items) {
    super('No hay stock suficiente para registrar el pedido', {
      code: 'INSUFFICIENT_STOCK',
      details: { items },
    });
  }
}

// El código generado ya existe; se reintenta con otro.
export class DuplicateOrderCodeError extends AppError {
  constructor(options) {
    super('El código de pedido ya existe', { code: 'DUPLICATE_ORDER_CODE', ...options });
  }
}

// La conversación ya tiene un pedido con el mismo contenido.
export class DuplicateOrderContentError extends AppError {
  constructor(options) {
    super('El pedido ya está registrado en la conversación', {
      code: 'DUPLICATE_ORDER_CONTENT',
      ...options,
    });
  }
}
