// Error de aplicación con código estable y estado HTTP asociado.
export class AppError extends Error {
  constructor(message, { code = 'INTERNAL_ERROR', status = 500, details, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
