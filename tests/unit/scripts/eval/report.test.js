import { describe, expect, it } from 'vitest';
import {
  buildReport,
  describeExpectedTools,
  listFailures,
  mergeReports,
  renderMarkdownReport,
  summaryLines,
  toConsoleRows,
} from '../../../../scripts/lib/eval/report.js';

const DEFAULT_AT = '2026-12-16T10:30:00-05:00';

function turn(overrides = {}) {
  return {
    index: 1,
    at: '2026-12-16T15:30:00.000Z',
    user: '¿Aceptan Yape?',
    expected: { required: ['search_knowledge_base'], forbidden: ['search_products'], none: false },
    replies: ['Sí, aceptamos Yape,\nPlin y transferencias.'],
    modelCalled: true,
    status: 'completed',
    tools: [
      { name: 'search_knowledge_base', arguments: { query: '¿Qué métodos de pago aceptan?' } },
    ],
    usage: { modelCalls: 2, inputTokens: 1000, cachedInputTokens: 400, outputTokens: 50 },
    assertions: [
      { category: 'tools', label: 'usa search_knowledge_base', pass: true },
      { category: 'content', label: 'menciona Yape', pass: true },
    ],
    passed: true,
    ...overrides,
  };
}

function run(turns, effects = []) {
  const passed = turns.every((t) => t.passed) && effects.every((assertion) => assertion.pass);
  return {
    passed,
    turns,
    effects,
    usage: {
      modelCalls: 2,
      inputTokens: 1000,
      cachedInputTokens: 400,
      outputTokens: 50,
      reasoningTokens: 10,
      embeddingCalls: 1,
      embeddingTokens: 8,
    },
    durationMs: 900,
  };
}

const failedTurn = turn({
  index: 2,
  user: 'Sí, confirmo',
  expected: { required: ['create_order'], forbidden: [], none: false },
  replies: ['**Listo**, pedido registrado.'],
  tools: [
    {
      name: 'create_order',
      arguments: { items: [{ product_id: 1, quantity: 2 }], customer_confirmed: true },
      error: { code: 'INVALID_ARGUMENTS', message: 'x' },
    },
  ],
  assertions: [
    { category: 'tools', label: 'usa create_order', pass: true },
    { category: 'content', label: 'sin Markdown', pass: false, detail: 'negritas' },
  ],
  passed: false,
});

const scenarios = {
  yape: {
    id: 'faq-payment-methods',
    title: 'Paráfrasis de FAQ: ¿aceptan Yape?',
    category: 'knowledge',
  },
  order: { id: 'full-order', title: 'Pedido completo', category: 'orders' },
};

function report(overrides = {}) {
  return buildReport({
    startedAt: '2026-12-17T20:00:00.000Z',
    finishedAt: '2026-12-17T20:05:00.000Z',
    model: 'gpt-6-luna',
    reasoningEffort: 'low',
    embeddingModel: 'text-embedding-3-small',
    promptVersion: '1.2.0',
    defaultAt: DEFAULT_AT,
    runsPerScenario: 1,
    results: [
      { scenario: scenarios.yape, runs: [run([turn()])] },
      {
        scenario: scenarios.order,
        runs: [
          run(
            [turn(), failedTurn],
            [
              {
                category: 'effects',
                label: 'total del pedido S/ 65.50',
                pass: false,
                detail: 'no se registró ningún pedido',
              },
            ],
          ),
        ],
      },
    ],
    ...overrides,
  });
}

describe('buildReport', () => {
  it('reúne metadatos, métricas, consumo y costo de la ejecución', () => {
    const result = report();

    expect(result).toMatchObject({
      schemaVersion: 1,
      generatedAt: '2026-12-17T20:05:00.000Z',
      model: 'gpt-6-luna',
      reasoningEffort: 'low',
      defaultAt: DEFAULT_AT,
      pricing: {
        'gpt-6-luna': { input: 0.1, cachedInput: 0.1, output: 0.5 },
        'text-embedding-3-small': { input: 0.02 },
      },
      metrics: {
        scenarios: { passed: 1, total: 2 },
        toolDecisions: { passed: 3, total: 3 },
        content: { passed: 2, total: 3 },
        effects: { passed: 0, total: 1 },
      },
      usage: { modelCalls: 4, inputTokens: 2000, embeddingTokens: 16 },
    });
    expect(result.executions).toEqual([
      expect.objectContaining({
        number: 1,
        promptVersion: '1.2.0',
        scenarioIds: ['faq-payment-methods', 'full-order'],
      }),
    ]);
    expect(result.cost.total).toBeCloseTo((2000 * 0.1 + 100 * 0.5 + 16 * 0.02) / 1e6, 10);
    expect(result.scenarios[1]).toMatchObject({ passed: false, passedRuns: 0, previous: [] });
  });

  it('lista los fallos de cada turno y de los efectos', () => {
    expect(listFailures(report().scenarios[1])).toEqual([
      'turno 2: sin Markdown (negritas)',
      'efectos: total del pedido S/ 65.50 (no se registró ningún pedido)',
    ]);
  });
});

describe('mergeReports', () => {
  it('reemplaza los escenarios que se volvieron a correr y conserva su resultado anterior', () => {
    const previous = report();
    const rerun = buildReport({
      startedAt: '2026-12-17T21:00:00.000Z',
      finishedAt: '2026-12-17T21:01:00.000Z',
      model: 'gpt-6-luna',
      reasoningEffort: 'low',
      embeddingModel: 'text-embedding-3-small',
      promptVersion: '1.2.1',
      defaultAt: DEFAULT_AT,
      runsPerScenario: 1,
      results: [{ scenario: scenarios.order, runs: [run([turn()])] }],
    });

    const merged = mergeReports(previous, rerun);

    expect(merged.executions.map((execution) => execution.number)).toEqual([1, 2]);
    expect(merged.scenarios.map((scenario) => [scenario.id, scenario.promptVersion])).toEqual([
      ['faq-payment-methods', '1.2.0'],
      ['full-order', '1.2.1'],
    ]);
    expect(merged.scenarios[1]).toMatchObject({
      execution: 2,
      passed: true,
      previous: [
        {
          execution: 1,
          promptVersion: '1.2.0',
          passedRuns: 0,
          totalRuns: 1,
          failures: [
            'turno 2: sin Markdown (negritas)',
            'efectos: total del pedido S/ 65.50 (no se registró ningún pedido)',
          ],
        },
      ],
    });
    expect(merged.metrics.scenarios).toMatchObject({ passed: 2, total: 2 });
    expect(merged.usage.modelCalls).toBe(previous.usage.modelCalls + rerun.usage.modelCalls);
  });

  it('no combina reportes de otro modelo', () => {
    expect(() => mergeReports(report(), report({ model: 'otro-modelo' }))).toThrow(/otro modelo/);
  });
});

describe('renderMarkdownReport', () => {
  const markdown = renderMarkdownReport(report());

  it('incluye fecha, modelo, esfuerzo, versión del prompt y las métricas en español', () => {
    expect(markdown).toMatch(/^# Evaluación conversacional del asistente\n/);
    expect(markdown).toContain('jueves, 17 de diciembre de 2026, 3:05 p. m.');
    expect(markdown).toContain('| Modelo | `gpt-6-luna` |');
    expect(markdown).toContain('| Esfuerzo de razonamiento | `low` |');
    expect(markdown).toContain('| Versión del prompt | 1.2.0 |');
    expect(markdown).toContain('| Escenarios aprobados | 1/2 (50.0 %) |');
    expect(markdown).toContain('| Acierto en la decisión de herramientas | 3/3 turnos (100.0 %) |');
    expect(markdown).toContain('| Aserciones de contenido | 2/3 (66.7 %) |');
    expect(markdown).toContain('| Efectos en la base | 0/1 (0.0 %) |');
  });

  it('muestra tokens de entrada, caché y salida con el costo estimado', () => {
    expect(markdown).toContain('2,000 (caché: 800)');
    expect(markdown).toContain('100 (razonamiento: 20)');
    expect(markdown).toContain('`gpt-6-luna`: entrada $0.1, salida $0.5');
    expect(markdown).toMatch(/\| Total \| {2}\| \$0\.\d{4} \|/);
  });

  it('detalla cada escenario con la transcripción resumida y los fallos escapados', () => {
    expect(markdown).toContain(
      '| `full-order` Pedido completo | Pedidos | ✘ Falló | 2/2 | 1/2 | 0/1 | 1.2.0 |',
    );
    expect(markdown).toContain('### ✘ `full-order`: Pedido completo');
    expect(markdown).toContain('- Asistente: «Sí, aceptamos Yape, · Plin y transferencias.»');
    expect(markdown).toContain('- Asistente: «\\*\\*Listo\\*\\*, pedido registrado.»');
    expect(markdown).toContain(
      '- Herramientas usadas: `create_order(2 × #1; confirmado: sí) → error INVALID_ARGUMENTS`',
    );
    expect(markdown).toContain(
      '- Herramientas esperadas: `search_knowledge_base` (sin `search_products`)',
    );
    expect(markdown).toContain('- Fallos: sin Markdown (negritas)');
    expect(markdown).toContain(
      'Efectos en la base: ✘ total del pedido S/ 65.50 (no se registró ningún pedido).',
    );
    expect(markdown).toContain('  - turno 2: sin Markdown (negritas)');
  });

  it('incluye el análisis escrito a mano después de los fallos', () => {
    const text = renderMarkdownReport(report(), {
      analysis: '\nEl fallo de `full-order` es razonable.\n',
    });

    expect(text).toContain('## Fallos');
    expect(text).toMatch(
      /## Análisis\n\nEl fallo de `full-order` es razonable\.\n\n## Detalle por escenario/,
    );
    expect(renderMarkdownReport(report(), { analysis: '  ' })).not.toContain('## Análisis');
  });

  it('indica las ejecuciones previas de un escenario combinado', () => {
    const merged = mergeReports(
      report(),
      report({
        promptVersion: '1.2.1',
        results: [{ scenario: scenarios.order, runs: [run([turn()])] }],
      }),
    );

    const text = renderMarkdownReport(merged);

    expect(text).toContain('| Versión del prompt | 1.2.0, 1.2.1 |');
    expect(text).toContain('Ejecución anterior 1 (prompt 1.2.0): falló: turno 2: sin Markdown');
    expect(text).toContain('El consumo suma todas las ejecuciones del reporte');
    expect(text).toMatch(/\| 1 +\| .+ \| 1\.2\.0 +\| 1\/2 \(50\.0 %\) +\|/);
    expect(text).toMatch(/\| 2 +\| .+ \| 1\.2\.1 +\| 1\/1 \(100\.0 %\) +\|/);
    expect(text).toContain('Ningún escenario falló.');
  });
});

describe('salida de consola', () => {
  it('genera una fila por turno con herramientas esperadas y reales, y otra con los efectos', () => {
    const rows = toConsoleRows(report().scenarios[1].runs[0]);

    expect(rows).toEqual([
      {
        Turno: 1,
        Cliente: '¿Aceptan Yape?',
        Esperadas: 'search_knowledge_base (sin search_products)',
        Reales: 'search_knowledge_base',
        Resultado: '✔',
        Motivo: '',
      },
      {
        Turno: 2,
        Cliente: 'Sí, confirmo',
        Esperadas: 'create_order',
        Reales: 'create_order',
        Resultado: '✘',
        Motivo: 'sin Markdown (negritas)',
      },
      {
        Turno: 'efectos',
        Cliente: '',
        Esperadas: '',
        Reales: '',
        Resultado: '✘',
        Motivo: 'total del pedido S/ 65.50 (no se registró ningún pedido)',
      },
    ]);
  });

  it('describe las herramientas esperadas y resume las métricas', () => {
    expect(describeExpectedTools({ required: [], forbidden: [], none: true })).toBe('ninguna');
    expect(describeExpectedTools({ required: [], forbidden: ['create_order'], none: false })).toBe(
      'cualquiera (sin create_order)',
    );
    expect(summaryLines(report())).toEqual([
      'Escenarios aprobados: 1/2 (50.0 %)',
      'Acierto en la decisión de herramientas: 3/3 turnos (100.0 %)',
      'Aserciones de contenido: 2/3 (66.7 %)',
      'Efectos en la base: 0/1 (0.0 %)',
      'Llamadas al modelo: 4; tokens de entrada 2,000 (caché 800), salida 100; embeddings 16',
      expect.stringMatching(/^Costo estimado: \$0\.\d{4}$/),
    ]);
  });
});
