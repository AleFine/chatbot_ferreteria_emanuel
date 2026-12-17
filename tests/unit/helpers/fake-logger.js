import { vi } from 'vitest';

// Logger falso con la interfaz de pino que registra las llamadas por nivel.
export function createFakeLogger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}
