import { AppError, ValidationError } from '../../../shared/errors/index.js';

const SUMMARY_MAX_LENGTH = 600;

export const TOOL_ERROR_CODES = Object.freeze({
  unknownTool: 'UNKNOWN_TOOL',
  invalidArguments: 'INVALID_ARGUMENTS',
  failed: 'TOOL_FAILED',
});

// Rechazo previsto por la herramienta: el modelo recibe su código, mensaje y detalles para corregirse.
export class ToolRejectionError extends AppError {
  constructor(code, message, details) {
    super(message, { code, status: 422, details });
  }
}

function truncate(text, maxLength = SUMMARY_MAX_LENGTH) {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

// Exige el formato del modo estricto: objeto cerrado con todas sus propiedades obligatorias.
function assertStrictSchema(name, parameters) {
  const properties = Object.keys(parameters?.properties ?? {});
  const required = parameters?.required ?? [];
  const isStrict =
    parameters?.type === 'object' &&
    parameters.additionalProperties === false &&
    properties.length === required.length &&
    properties.every((property) => required.includes(property));
  if (!isStrict) {
    throw new TypeError(`El esquema de la herramienta "${name}" no cumple el modo estricto`);
  }
}

function describeIssues(error) {
  return error.issues
    .map((issue) => `${issue.path.map(String).join('.') || 'argumentos'}: ${issue.message}`)
    .join('; ');
}

function failure(code, message, args, cause, details) {
  return { arguments: args, error: { code, message, ...(details && { details }) }, cause };
}

function defaultSummary(args, outcome) {
  return JSON.stringify({ arguments: args, ...outcome });
}

/**
 * Registro de herramientas del asistente. Cada herramienta define:
 * { name, description, parameters (JSON Schema estricto), argsSchema (zod), execute(args, context),
 *   summarize?(args, result) }.
 * Agregar una herramienta no requiere cambios en el loop del agente.
 */
export function createToolRegistry(tools) {
  const byName = new Map();
  for (const tool of tools) {
    if (byName.has(tool.name)) throw new TypeError(`Herramienta duplicada: ${tool.name}`);
    assertStrictSchema(tool.name, tool.parameters);
    byName.set(tool.name, tool);
  }

  const definitions = Object.freeze(
    tools.map(({ name, description, parameters }) =>
      Object.freeze({ name, description, parameters }),
    ),
  );

  // Nunca lanza: los errores vuelven como { error: { code, message, details? } } para el modelo.
  async function invoke({ name, arguments: rawArguments }, context) {
    const tool = byName.get(name);
    if (!tool) {
      return failure(
        TOOL_ERROR_CODES.unknownTool,
        `La herramienta "${name}" no existe`,
        rawArguments,
      );
    }

    let json;
    try {
      json = JSON.parse(rawArguments);
    } catch {
      return failure(
        TOOL_ERROR_CODES.invalidArguments,
        'Los argumentos no son un JSON válido',
        rawArguments,
      );
    }

    const parsed = tool.argsSchema.safeParse(json);
    if (!parsed.success) {
      return failure(TOOL_ERROR_CODES.invalidArguments, describeIssues(parsed.error), json);
    }

    try {
      return { arguments: parsed.data, result: await tool.execute(parsed.data, context) };
    } catch (err) {
      if (err instanceof ToolRejectionError) {
        return failure(err.code, err.message, parsed.data, undefined, err.details);
      }
      if (err instanceof ValidationError) {
        return failure(
          TOOL_ERROR_CODES.invalidArguments,
          err.message,
          parsed.data,
          err,
          err.details,
        );
      }
      return failure(
        TOOL_ERROR_CODES.failed,
        'No se pudo completar la consulta en este momento',
        parsed.data,
        err,
      );
    }
  }

  // Resumen compacto de una llamada ya ejecutada, para el historial de turnos anteriores.
  function summarize(name, { arguments: args, result, error } = {}) {
    if (error) return truncate(`${name}(${JSON.stringify(args)}) → error ${error.code}`);
    const tool = byName.get(name);
    const summary = tool?.summarize
      ? tool.summarize(args, result)
      : defaultSummary(args, { result });
    return truncate(`${name}: ${summary}`);
  }

  return { definitions, has: (name) => byName.has(name), invoke, summarize };
}
