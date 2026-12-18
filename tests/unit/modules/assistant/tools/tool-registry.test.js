import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { createAssistantToolRegistry } from '../../../../../src/modules/assistant/tools/index.js';
import {
  createToolRegistry,
  ToolRejectionError,
} from '../../../../../src/modules/assistant/tools/tool-registry.js';
import { ValidationError } from '../../../../../src/shared/errors/index.js';

function echoTool(overrides = {}) {
  return {
    name: 'echo',
    description: 'Devuelve el texto',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({ text: z.string().trim().min(1) }),
    execute: async ({ text }, context) => ({ text, customerId: context.customerId }),
    ...overrides,
  };
}

describe('createToolRegistry', () => {
  it('expone nombre, descripción y parámetros de cada herramienta', () => {
    const registry = createToolRegistry([echoTool()]);

    expect(registry.definitions).toEqual([
      { name: 'echo', description: 'Devuelve el texto', parameters: echoTool().parameters },
    ]);
    expect(registry.has('echo')).toBe(true);
    expect(registry.has('otra')).toBe(false);
  });

  it.each([
    ['sin additionalProperties: false', { additionalProperties: true }],
    ['con una propiedad opcional', { required: [] }],
  ])('rechaza un esquema %s', (_, change) => {
    const tool = echoTool();
    tool.parameters = { ...tool.parameters, ...change };

    expect(() => createToolRegistry([tool])).toThrow(/modo estricto/);
  });

  it('rechaza nombres duplicados', () => {
    expect(() => createToolRegistry([echoTool(), echoTool()])).toThrow(/duplicada/);
  });

  it('valida los argumentos con zod y ejecuta con el contexto', async () => {
    const registry = createToolRegistry([echoTool()]);

    const outcome = await registry.invoke(
      { name: 'echo', arguments: '{"text":"  hola  "}' },
      { customerId: 3 },
    );

    expect(outcome).toEqual({
      arguments: { text: 'hola' },
      result: { text: 'hola', customerId: 3 },
    });
  });

  it.each([
    ['un JSON inválido', '{"text":', 'INVALID_ARGUMENTS'],
    ['un argumento vacío', '{"text":"   "}', 'INVALID_ARGUMENTS'],
    ['propiedades extra', '{"text":"a","extra":1}', 'INVALID_ARGUMENTS'],
  ])('devuelve un error como dato ante %s', async (_, rawArguments, code) => {
    const registry = createToolRegistry([echoTool()]);

    const outcome = await registry.invoke({ name: 'echo', arguments: rawArguments }, {});

    expect(outcome.error).toEqual({ code, message: expect.any(String) });
    expect(outcome).not.toHaveProperty('result');
  });

  it('devuelve UNKNOWN_TOOL si la herramienta no existe', async () => {
    const outcome = await createToolRegistry([echoTool()]).invoke(
      { name: 'create_order', arguments: '{}' },
      {},
    );

    expect(outcome.error.code).toBe('UNKNOWN_TOOL');
  });

  it('convierte una ValidationError de la ejecución en INVALID_ARGUMENTS con su mensaje', async () => {
    const registry = createToolRegistry([
      echoTool({
        execute: async () => {
          throw new ValidationError('La consulta es demasiado larga');
        },
      }),
    ]);

    const outcome = await registry.invoke({ name: 'echo', arguments: '{"text":"a"}' }, {});

    expect(outcome.error).toEqual({
      code: 'INVALID_ARGUMENTS',
      message: 'La consulta es demasiado larga',
    });
  });

  it('incluye los detalles de una ValidationError para que el modelo sepa qué corregir', async () => {
    const details = [
      { path: 'items.0.quantity', message: 'La cantidad máxima por producto es 100' },
    ];
    const registry = createToolRegistry([
      echoTool({
        execute: async () => {
          throw new ValidationError('Los productos del pedido no son válidos', { details });
        },
      }),
    ]);

    const outcome = await registry.invoke({ name: 'echo', arguments: '{"text":"a"}' }, {});

    expect(outcome.error).toEqual({
      code: 'INVALID_ARGUMENTS',
      message: 'Los productos del pedido no son válidos',
      details,
    });
  });

  it('entrega al modelo el código, el mensaje y los detalles de un rechazo previsto', async () => {
    const registry = createToolRegistry([
      echoTool({
        execute: async () => {
          throw new ToolRejectionError('INSUFFICIENT_STOCK', 'No hay stock', { items: [1] });
        },
      }),
    ]);

    const outcome = await registry.invoke({ name: 'echo', arguments: '{"text":"a"}' }, {});

    expect(outcome).toEqual({
      arguments: { text: 'a' },
      error: { code: 'INSUFFICIENT_STOCK', message: 'No hay stock', details: { items: [1] } },
      cause: undefined,
    });
  });

  it('oculta al modelo el detalle de los demás errores y conserva la causa para el log', async () => {
    const cause = new Error('connect ECONNREFUSED 127.0.0.1:6333');
    const registry = createToolRegistry([
      echoTool({
        execute: async () => {
          throw cause;
        },
      }),
    ]);

    const outcome = await registry.invoke({ name: 'echo', arguments: '{"text":"a"}' }, {});

    expect(outcome.error).toEqual({
      code: 'TOOL_FAILED',
      message: 'No se pudo completar la consulta en este momento',
    });
    expect(outcome.cause).toBe(cause);
  });

  it('resume llamadas con el resumen propio de la herramienta, uno genérico o el error', () => {
    const registry = createToolRegistry([
      echoTool({ summarize: ({ text }, result) => `"${text}" → ${result.text}` }),
      echoTool({ name: 'plain' }),
    ]);

    expect(registry.summarize('echo', { arguments: { text: 'a' }, result: { text: 'A' } })).toBe(
      'echo: "a" → A',
    );
    expect(registry.summarize('plain', { arguments: { text: 'a' }, result: { ok: true } })).toBe(
      'plain: {"arguments":{"text":"a"},"result":{"ok":true}}',
    );
    expect(
      registry.summarize('echo', {
        arguments: { text: 'a' },
        error: { code: 'TOOL_FAILED', message: 'x' },
      }),
    ).toBe('echo({"text":"a"}) → error TOOL_FAILED');
  });

  it('acorta los resúmenes largos', () => {
    const registry = createToolRegistry([echoTool({ name: 'plain' })]);

    const summary = registry.summarize('plain', {
      arguments: {},
      result: { text: 'x'.repeat(2000) },
    });

    expect(summary.length).toBeLessThanOrEqual(600);
    expect(summary.endsWith('…')).toBe(true);
  });
});

describe('createAssistantToolRegistry', () => {
  const registry = createAssistantToolRegistry({
    searchKnowledgeBase: async () => [],
    searchProducts: async () => [],
    checkAvailability: async () => ({}),
    createOrder: async () => ({}),
    pendingQuestionRepository: { create: async () => ({ id: 1 }) },
  });

  it('registra las herramientas de esta versión en un orden estable', () => {
    expect(registry.definitions.map((definition) => definition.name)).toEqual([
      'search_knowledge_base',
      'search_products',
      'list_catalog',
      'check_availability',
      'create_order',
      'register_pending_question',
    ]);
  });

  it('describe en cada herramienta cuándo usarla y cuándo no', () => {
    for (const { description } of registry.definitions) {
      expect(description).toMatch(/Úsala/);
      expect(description).toMatch(/No la uses/);
    }
  });
});
