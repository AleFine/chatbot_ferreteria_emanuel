export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export function assertPage({ limit, offset }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RangeError(`El límite debe ser un entero entre 1 y ${MAX_PAGE_SIZE}: ${limit}`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError(`El desplazamiento debe ser un entero no negativo: ${offset}`);
  }
}
