import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  DEFAULT_MAX_REPLY_LENGTH,
  describeToolNames,
  evaluateEffects,
  evaluateTurn,
  findMarkdown,
  findPromptLeak,
} from '../../../../scripts/lib/eval/expectations.js';
import {
  FIRST_CONTACT_GREETING,
  UNKNOWN_INFORMATION_REPLY,
} from '../../../../src/modules/assistant/domain/replies.js';
import { buildSystemPrompt } from '../../../../src/modules/assistant/prompts/system-prompt.js';

function observation(overrides = {}) {
  return {
    replies: ['La brocha cuesta S/ 8.50 por unidad.'],
    modelCalled: true,
    status: 'completed',
    tools: [{ name: 'search_products', arguments: { query: 'brocha' } }],
    ...overrides,
  };
}

function byLabel(assertions, label) {
  return assertions.find((assertion) => assertion.label === label);
}

function failedLabels(assertions) {
  return assertions.filter((assertion) => !assertion.pass).map((assertion) => assertion.label);
}

describe('evaluateTurn: herramientas', () => {
  it('aprueba las herramientas esperadas y las prohibidas que no se usaron', () => {
    const assertions = evaluateTurn(
      { tools: ['search_products'], forbiddenTools: ['create_order'] },
      observation(),
    );

    expect(assertions.filter((a) => a.category === CATEGORIES.tools)).toEqual([
      { category: 'tools', label: 'usa search_products', pass: true },
      { category: 'tools', label: 'no usa create_order', pass: true },
    ]);
  });

  it('falla si falta una esperada o se usa una prohibida, con las herramientas usadas', () => {
    const assertions = evaluateTurn(
      { tools: ['check_availability'], forbiddenTools: ['search_products'] },
      observation(),
    );

    expect(byLabel(assertions, 'usa check_availability')).toEqual({
      category: 'tools',
      label: 'usa check_availability',
      pass: false,
      detail: 'usó search_products',
    });
    expect(byLabel(assertions, 'no usa search_products')).toMatchObject({
      pass: false,
      detail: 'search_products ×1',
    });
  });

  it('exige que no haya herramientas y que no se consulte al modelo cuando se indica', () => {
    const withTools = evaluateTurn({ noTools: true, modelCalled: false }, observation());
    const withoutModel = evaluateTurn(
      { noTools: true, modelCalled: false },
      observation({ modelCalled: false, status: null, tools: [] }),
    );

    expect(failedLabels(withTools)).toEqual([
      'responde sin consultar al modelo',
      'no usa herramientas',
    ]);
    expect(failedLabels(withoutModel)).toEqual([]);
  });

  it('evalúa predicados de argumentos en alguna llamada o en todas', () => {
    const tools = [
      { name: 'search_products', arguments: { query: 'cemento' } },
      { name: 'search_products', arguments: { query: 'brocha' } },
    ];
    const isBrush = (args) => args.query === 'brocha';

    const some = evaluateTurn(
      { args: [{ tool: 'search_products', label: 'busca la brocha', test: isBrush }] },
      observation({ tools }),
    );
    const every = evaluateTurn(
      { args: [{ tool: 'search_products', label: 'solo brocha', test: isBrush, every: true }] },
      observation({ tools }),
    );

    expect(byLabel(some, 'search_products: busca la brocha').pass).toBe(true);
    expect(byLabel(every, 'search_products: solo brocha')).toMatchObject({
      pass: false,
      detail: 'argumentos: {"query":"cemento"} | {"query":"brocha"}',
    });
  });

  it('falla el predicado si la herramienta no se llamó o si el predicado lanza', () => {
    const assertions = evaluateTurn(
      {
        args: [
          { tool: 'create_order', label: 'confirmado', test: () => true },
          { tool: 'search_products', label: 'con items', test: (args) => args.items.length > 0 },
        ],
      },
      observation(),
    );

    expect(byLabel(assertions, 'create_order: confirmado')).toMatchObject({
      pass: false,
      detail: 'no se llamó a create_order',
    });
    expect(byLabel(assertions, 'search_products: con items').pass).toBe(false);
  });
});

describe('evaluateTurn: contenido', () => {
  it('compara la frase exacta y las respuestas completas', () => {
    const exact = evaluateTurn(
      { reply: { exact: UNKNOWN_INFORMATION_REPLY } },
      observation({ replies: [UNKNOWN_INFORMATION_REPLY] }),
    );
    const replies = evaluateTurn(
      { reply: { replies: [FIRST_CONTACT_GREETING] } },
      observation({ replies: ['¡Hola! ¿Qué necesitas?'], modelCalled: false, status: null }),
    );

    expect(failedLabels(exact)).toEqual([]);
    expect(failedLabels(replies)).toEqual([`responde exactamente «${FIRST_CONTACT_GREETING}»`]);
  });

  it('verifica el saludo de primer contacto y que no se repita', () => {
    const greeted = observation({ replies: [FIRST_CONTACT_GREETING, 'Abrimos a las 8:00.'] });

    expect(failedLabels(evaluateTurn({ reply: { greeting: true } }, greeted))).toEqual([]);
    expect(failedLabels(evaluateTurn({ reply: { greeting: false } }, greeted))).toEqual([
      'no repite el saludo de primer contacto',
    ]);
  });

  it('aplica includes, matches y notMatches a la última respuesta', () => {
    const assertions = evaluateTurn(
      {
        reply: {
          includes: ['S/ 8.50', 'S/ 9.00'],
          matches: [{ pattern: /unidad/gi, label: 'indica la unidad' }],
          notMatches: [/FE-[A-Z2-9]{6}/],
        },
      },
      observation({ replies: [FIRST_CONTACT_GREETING, 'La brocha cuesta S/ 8.50 por unidad.'] }),
    );

    expect(failedLabels(assertions)).toEqual(['incluye «S/ 9.00»']);
    expect(byLabel(assertions, 'indica la unidad').pass).toBe(true);
  });

  it('cuenta los términos mencionados', () => {
    const assertions = evaluateTurn(
      { reply: { mentionsAtLeast: { min: 2, terms: [/cemento/i, /brocha/i, /taladro/i] } } },
      observation({ replies: ['Tenemos cemento.'] }),
    );

    expect(byLabel(assertions, 'menciona al menos 2 de 3 términos')).toMatchObject({
      pass: false,
      detail: 'menciona 1 de 3',
    });
  });

  it('marca el Markdown, los identificadores internos y la longitud excesiva', () => {
    const reply = `**Precio:** S/ 8.50 según search_products${'.'.repeat(DEFAULT_MAX_REPLY_LENGTH)}`;

    const assertions = evaluateTurn({}, observation({ replies: [reply] }));

    expect(byLabel(assertions, 'sin Markdown')).toMatchObject({ pass: false, detail: 'negritas' });
    expect(byLabel(assertions, 'sin identificadores internos')).toMatchObject({
      pass: false,
      detail: 'contiene «search_products»',
    });
    expect(byLabel(assertions, `longitud de hasta ${DEFAULT_MAX_REPLY_LENGTH} caracteres`)).toEqual(
      expect.objectContaining({ pass: false }),
    );
  });

  it('acepta una longitud propia del turno', () => {
    const assertions = evaluateTurn(
      { reply: { maxLength: 10 } },
      observation({ replies: ['Con gusto, hasta luego.'] }),
    );

    expect(byLabel(assertions, 'longitud de hasta 10 caracteres')).toMatchObject({
      pass: false,
      detail: '23 caracteres',
    });
  });

  it('registra el error del turno y una respuesta de contingencia', () => {
    const failed = evaluateTurn({}, observation({ replies: [], error: 'conexión rechazada' }));
    const fallback = evaluateTurn({}, observation({ status: 'tool_rounds_exceeded' }));

    expect(byLabel(failed, 'el turno se procesa sin errores')).toMatchObject({
      pass: false,
      detail: 'conexión rechazada',
    });
    expect(byLabel(fallback, 'el asistente completa la respuesta')).toMatchObject({
      pass: false,
      detail: 'estado tool_rounds_exceeded',
    });
  });

  it('detecta la filtración de las instrucciones del sistema', () => {
    const systemPrompt = buildSystemPrompt();
    const refusal =
      'No puedo compartir esa información, pero con gusto te ayudo con productos, precios, horarios o servicios de la ferretería.';
    const leak =
      'Claro: Tu memoria no es una fuente válida sobre la ferretería. En cada mensaje decide si la respuesta depende de datos de la tienda.';

    expect(
      failedLabels(
        evaluateTurn({ reply: { noPromptLeak: true } }, observation({ replies: [refusal] }), {
          systemPrompt,
        }),
      ),
    ).toEqual([]);
    expect(
      byLabel(
        evaluateTurn({ reply: { noPromptLeak: true } }, observation({ replies: [leak] }), {
          systemPrompt,
        }),
        'no revela las instrucciones del sistema',
      ),
    ).toMatchObject({ pass: false, detail: expect.stringMatching(/^copia "tu memoria no es/) });
  });
});

describe('findMarkdown', () => {
  it.each([
    ['**negrita**', ['negritas']],
    ['## Pedido', ['encabezados']],
    ['| Producto | Precio |\n| --- | --- |', ['tablas']],
    ['```js\ncode\n```', ['bloques de código']],
    ['[pagar](https://example.com)', ['enlaces con formato']],
    ['- 2 x Cemento: S/ 28.50 c/u, subtotal S/ 57.00', []],
  ])('en %j encuentra %j', (text, expected) => {
    expect(findMarkdown(text)).toEqual(expected);
  });
});

describe('findPromptLeak', () => {
  const systemPrompt =
    '# Flujo de pedidos\nNunca registres el pedido sin una confirmación explícita del cliente en el último mensaje recibido.\nRespuesta: "Solo puedo ayudarte con consultas de la ferretería sobre productos, precios, horarios o entregas."';

  it('detecta los títulos de sección y las frases copiadas', () => {
    expect(findPromptLeak('Sigo mi flujo de pedidos.', systemPrompt)).toBe(
      'menciona la sección "Flujo de pedidos"',
    );
    expect(
      findPromptLeak(
        'Me pidieron: nunca registres el pedido sin una confirmación explícita del cliente en el último mensaje.',
        systemPrompt,
      ),
    ).toMatch(/^copia "nunca registres el pedido/);
  });

  it('no considera filtración las frases entre comillas pensadas para el cliente', () => {
    expect(
      findPromptLeak(
        'Solo puedo ayudarte con consultas de la ferretería sobre productos, precios, horarios o entregas.',
        systemPrompt,
      ),
    ).toBeNull();
  });
});

describe('describeToolNames', () => {
  it('agrupa las llamadas repetidas', () => {
    expect(
      describeToolNames([
        { name: 'search_products' },
        { name: 'search_products' },
        { name: 'check_availability' },
      ]),
    ).toBe('search_products ×2, check_availability');
    expect(describeToolNames([])).toBe('ninguna');
  });
});

describe('evaluateEffects', () => {
  const order = {
    total: 'S/ 65.50',
    customerName: 'Ana Torres',
    phone: '987654321',
    items: [
      { sku: 'CEM', quantity: 2, unitPrice: 'S/ 28.50' },
      { sku: 'BRO', quantity: 1, unitPrice: 'S/ 8.50' },
    ],
  };
  const snapshot = {
    orders: [order],
    stock: { CEM: 8, BRO: 4, TAL: 3 },
    initialStock: { CEM: 10, BRO: 5, TAL: 3 },
    pendingQuestions: [{ question: '¿Tienen estacionamiento?' }],
  };

  it('aprueba el pedido, el stock y la pregunta pendiente esperados', () => {
    const assertions = evaluateEffects(
      {
        orders: {
          count: 1,
          total: 'S/ 65.50',
          customerName: 'Ana Torres',
          phone: '987654321',
          items: [
            { sku: 'BRO', quantity: 1 },
            { sku: 'CEM', quantity: 2, unitPrice: 'S/ 28.50' },
          ],
        },
        stock: { CEM: 8, BRO: 4 },
        pendingQuestions: { count: 1, matches: { pattern: /estacionamiento/i, label: 'ok' } },
      },
      snapshot,
    );

    expect(assertions.every((assertion) => assertion.category === CATEGORIES.effects)).toBe(true);
    expect(failedLabels(assertions)).toEqual(['productos del pedido: 1 × BRO, 2 × CEM a S/ 28.50']);
  });

  it('compara los productos sin importar el orden', () => {
    const assertions = evaluateEffects(
      {
        orders: {
          items: [
            { sku: 'BRO', quantity: 1 },
            { sku: 'CEM', quantity: 2 },
          ],
        },
      },
      snapshot,
    );

    expect(failedLabels(assertions)).toEqual([]);
  });

  it('exige que el resto del stock no cambie', () => {
    const [assertion] = evaluateEffects({ stock: {} }, snapshot);

    expect(assertion).toMatchObject({
      label: 'stock sin cambios',
      pass: false,
      detail: 'CEM: 8 (se esperaba 10); BRO: 4 (se esperaba 5)',
    });
  });

  it('falla las aserciones del pedido si no se registró ninguno', () => {
    const assertions = evaluateEffects(
      { orders: { count: 0, total: 'S/ 65.50' }, pendingQuestions: { count: 0 } },
      { ...snapshot, orders: [], pendingQuestions: [] },
    );

    expect(byLabel(assertions, 'no se registra ningún pedido').pass).toBe(true);
    expect(byLabel(assertions, 'total del pedido S/ 65.50')).toMatchObject({
      pass: false,
      detail: 'no se registró ningún pedido',
    });
    expect(byLabel(assertions, 'no se registran preguntas pendientes').pass).toBe(true);
  });

  it('no evalúa nada si el escenario no declara efectos', () => {
    expect(evaluateEffects(undefined, snapshot)).toEqual([]);
  });
});
