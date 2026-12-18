import { STORE_SCHEDULE } from '../../../src/modules/assistant/domain/store-schedule.js';
import { formatDateTime } from '../../../src/shared/time/zoned-date.js';
import { CATEGORIES, describeToolNames } from './expectations.js';
import {
  computeMetrics,
  estimateCost,
  PRICING_USD_PER_MILLION,
  rate,
  sumCosts,
  sumUsage,
} from './metrics.js';

export const REPORT_SCHEMA_VERSION = 1;

export const CATEGORY_LABELS = Object.freeze({
  greeting: 'Saludo',
  knowledge: 'Preguntas frecuentes',
  products: 'Productos',
  orders: 'Pedidos',
  guardrails: 'Límites',
});

const TRANSCRIPT_MAX_LENGTH = 400;
const CONSOLE_TEXT_LENGTH = 38;
const CONSOLE_REASON_LENGTH = 90;
const numberFormat = new Intl.NumberFormat('es-PE');

function truncate(text, maxLength) {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function singleLine(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' · ');
}

// Escapa lo que Markdown interpretaría; el guion bajo dentro de una palabra no forma énfasis.
function escapeMarkdown(text) {
  return text
    .replace(/[\\`*[\]<>|~]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_');
}

function codeSpan(text) {
  return `\`${text.replaceAll('`', "'")}\``;
}

function transcriptText(text) {
  return escapeMarkdown(truncate(singleLine(text), TRANSCRIPT_MAX_LENGTH));
}

function formatDate(iso) {
  return formatDateTime(new Date(iso), STORE_SCHEDULE.timeZone);
}

function formatPercent(percent) {
  return percent === null ? '–' : `${percent.toFixed(1)} %`;
}

export function formatRate({ passed, total, percent }, unit = '') {
  return `${passed}/${total}${unit} (${formatPercent(percent)})`;
}

function formatUsd(value) {
  return value === null ? 'n/d' : `$${value.toFixed(4)}`;
}

function formatNumber(value) {
  return numberFormat.format(value);
}

function categoryCount(assertions, category) {
  const ofCategory = assertions.filter((assertion) => assertion.category === category);
  if (ofCategory.length === 0) return '–';
  return `${ofCategory.filter((assertion) => assertion.pass).length}/${ofCategory.length}`;
}

function runAssertions(run) {
  return [...run.turns.flatMap((turn) => turn.assertions), ...run.effects];
}

function describeFailure(assertion) {
  return assertion.detail ? `${assertion.label} (${assertion.detail})` : assertion.label;
}

function failureReasons(assertions) {
  return assertions
    .filter((assertion) => !assertion.pass)
    .map(describeFailure)
    .join('; ');
}

// Fallos de un escenario, uno por turno o por los efectos.
export function listFailures(scenario) {
  const lines = [];
  scenario.runs.forEach((run, runIndex) => {
    const prefix = scenario.runs.length > 1 ? `ejecución ${runIndex + 1}, ` : '';
    for (const turn of run.turns) {
      const reasons = failureReasons(turn.assertions);
      if (reasons) lines.push(`${prefix}turno ${turn.index}: ${reasons}`);
    }
    const effects = failureReasons(run.effects);
    if (effects) lines.push(`${prefix}efectos: ${effects}`);
  });
  return lines;
}

function finalizeReport(report) {
  return {
    ...report,
    metrics: computeMetrics(report.scenarios),
    usage: sumUsage(report.executions.map((execution) => execution.usage)),
    cost: sumCosts(report.executions.map((execution) => execution.cost)),
  };
}

/**
 * Reporte de una ejecución de la suite. results = [{ scenario, runs }], con los runs que devuelve
 * runScenario. Incluye las métricas, el consumo y el costo estimado.
 */
export function buildReport({
  startedAt,
  finishedAt,
  model,
  reasoningEffort,
  embeddingModel,
  promptVersion,
  defaultAt,
  runsPerScenario,
  results,
  pricing = PRICING_USD_PER_MILLION,
}) {
  const scenarios = results.map(({ scenario, runs }) => ({
    id: scenario.id,
    title: scenario.title,
    category: scenario.category,
    promptVersion,
    execution: 1,
    passed: runs.every((run) => run.passed),
    passedRuns: runs.filter((run) => run.passed).length,
    runs,
    previous: [],
  }));
  const usage = sumUsage(scenarios.flatMap((scenario) => scenario.runs.map((run) => run.usage)));

  return finalizeReport({
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt: finishedAt,
    model,
    reasoningEffort,
    embeddingModel,
    defaultAt,
    pricing: { [model]: pricing[model] ?? null, [embeddingModel]: pricing[embeddingModel] ?? null },
    executions: [
      {
        number: 1,
        startedAt,
        finishedAt,
        promptVersion,
        runsPerScenario,
        scenarioIds: scenarios.map((scenario) => scenario.id),
        usage,
        cost: estimateCost(usage, { model, embeddingModel }, pricing),
      },
    ],
    scenarios,
  });
}

function summarizePrevious(scenario) {
  return {
    execution: scenario.execution,
    promptVersion: scenario.promptVersion,
    passedRuns: scenario.passedRuns,
    totalRuns: scenario.runs.length,
    failures: listFailures(scenario),
  };
}

/**
 * Agrega una ejecución nueva a un reporte anterior: los escenarios que se volvieron a correr
 * reemplazan su resultado y guardan el anterior en previous; el resto se conserva.
 */
export function mergeReports(previous, current) {
  if (previous.schemaVersion !== current.schemaVersion) {
    throw new Error('El reporte anterior tiene otro formato; genera uno nuevo sin --merge');
  }
  if (
    previous.model !== current.model ||
    previous.reasoningEffort !== current.reasoningEffort ||
    previous.embeddingModel !== current.embeddingModel
  ) {
    throw new Error(
      'El reporte anterior usa otro modelo o esfuerzo de razonamiento; genera uno nuevo sin --merge',
    );
  }

  const number = previous.executions.length + 1;
  const executions = [
    ...previous.executions,
    ...current.executions.map((execution) => ({ ...execution, number })),
  ];
  const scenarios = [...previous.scenarios];
  for (const scenario of current.scenarios) {
    const position = scenarios.findIndex((candidate) => candidate.id === scenario.id);
    const old = scenarios[position];
    const entry = {
      ...scenario,
      execution: number,
      previous: old ? [...old.previous, summarizePrevious(old)] : [],
    };
    if (old) scenarios[position] = entry;
    else scenarios.push(entry);
  }

  return finalizeReport({ ...current, executions, scenarios });
}

function describeArguments(args) {
  if (args === null || typeof args !== 'object') return truncate(String(args ?? ''), 60);
  if (typeof args.query === 'string') return `"${args.query}"`;
  if (typeof args.question === 'string') return `"${args.question}"`;
  const parts = [];
  if (Array.isArray(args.items)) {
    parts.push(args.items.map((item) => `${item.quantity} × #${item.product_id}`).join(', '));
  }
  if (typeof args.customer_confirmed === 'boolean') {
    parts.push(`confirmado: ${args.customer_confirmed ? 'sí' : 'no'}`);
  }
  return parts.join('; ');
}

function describeToolCall(tool) {
  const outcome = tool.error ? ` → error ${tool.error.code}` : '';
  return `${tool.name}(${describeArguments(tool.arguments)})${outcome}`;
}

export function describeExpectedTools({ required, forbidden, none }, formatName = (name) => name) {
  const expected = none ? 'ninguna' : required.map(formatName).join(', ') || 'cualquiera';
  return forbidden.length > 0
    ? `${expected} (sin ${forbidden.map(formatName).join(', ')})`
    : expected;
}

// Filas de console.table para una ejecución de un escenario.
export function toConsoleRows(run) {
  const rows = run.turns.map((turn) => ({
    Turno: turn.index,
    Cliente: truncate(turn.user, CONSOLE_TEXT_LENGTH),
    Esperadas: describeExpectedTools(turn.expected),
    Reales: describeToolNames(turn.tools),
    Resultado: turn.passed ? '✔' : '✘',
    Motivo: truncate(failureReasons(turn.assertions), CONSOLE_REASON_LENGTH),
  }));
  if (run.effects.length > 0) {
    rows.push({
      Turno: 'efectos',
      Cliente: '',
      Esperadas: '',
      Reales: '',
      Resultado: run.effects.every((assertion) => assertion.pass) ? '✔' : '✘',
      Motivo: truncate(failureReasons(run.effects), CONSOLE_REASON_LENGTH),
    });
  }
  return rows;
}

// Líneas de resumen para la consola.
export function summaryLines(report) {
  const { metrics, usage, cost } = report;
  return [
    `Escenarios aprobados: ${formatRate(metrics.scenarios)}`,
    `Acierto en la decisión de herramientas: ${formatRate(metrics.toolDecisions, ' turnos')}`,
    `Aserciones de contenido: ${formatRate(metrics.content)}`,
    `Efectos en la base: ${formatRate(metrics.effects)}`,
    `Llamadas al modelo: ${usage.modelCalls}; tokens de entrada ${formatNumber(usage.inputTokens)} ` +
      `(caché ${formatNumber(usage.cachedInputTokens)}), salida ${formatNumber(usage.outputTokens)}; ` +
      `embeddings ${formatNumber(usage.embeddingTokens)}`,
    `Costo estimado: ${formatUsd(cost.total)}`,
  ];
}

function table(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function statusLabel(scenario) {
  const runs = scenario.runs.length > 1 ? ` (${scenario.passedRuns}/${scenario.runs.length})` : '';
  return `${scenario.passed ? '✔ Aprobado' : '✘ Falló'}${runs}`;
}

function promptVersions(report) {
  return [...new Set(report.scenarios.map((scenario) => scenario.promptVersion))].join(', ');
}

function describePricing(pricing) {
  return Object.entries(pricing)
    .filter(([, price]) => price)
    .map(([model, price]) => {
      const parts = [`entrada $${price.input}`];
      if (price.cachedInput !== undefined && price.cachedInput !== price.input) {
        parts.push(`caché $${price.cachedInput}`);
      }
      if (price.output !== undefined) parts.push(`salida $${price.output}`);
      return `\`${model}\`: ${parts.join(', ')}`;
    })
    .join('; ');
}

function headerSection(report) {
  const runsPerScenario = [...new Set(report.executions.map((e) => e.runsPerScenario))].join(', ');
  return [
    '# Evaluación conversacional del asistente',
    '',
    `Reporte generado con \`npm run eval\` el ${formatDate(report.generatedAt)} (hora de Lima). ` +
      'Cada escenario conversa con el modelo real a través de `HandleIncomingMessage`, sobre la base de pruebas reiniciada con los seeds y las colecciones de Qdrant de desarrollo en solo lectura.',
    '',
    table(
      ['Parámetro', 'Valor'],
      [
        ['Modelo', `\`${report.model}\``],
        ['Esfuerzo de razonamiento', `\`${report.reasoningEffort}\``],
        ['Versión del prompt', promptVersions(report)],
        ['Modelo de embeddings', `\`${report.embeddingModel}\``],
        ['Escenarios', String(report.scenarios.length)],
        ['Ejecuciones por escenario', runsPerScenario],
        ['Hora simulada por defecto', `${formatDate(report.defaultAt)} (tienda abierta)`],
      ],
    ),
  ];
}

function summarySection(report) {
  const { metrics } = report;
  const rows = [
    ['Escenarios aprobados', formatRate(metrics.scenarios)],
    ['Acierto en la decisión de herramientas', formatRate(metrics.toolDecisions, ' turnos')],
    ['Aserciones de herramientas', formatRate(metrics.toolAssertions)],
    ['Aserciones de contenido', formatRate(metrics.content)],
    ['Efectos en la base', formatRate(metrics.effects)],
  ];
  if (metrics.runs.total > metrics.scenarios.total) {
    rows.splice(1, 0, ['Ejecuciones aprobadas', formatRate(metrics.runs)]);
  }
  return [
    '## Resumen',
    '',
    table(['Métrica', 'Resultado'], rows),
    '',
    'Un turno acierta en la decisión de herramientas si llama a las esperadas, no llama a las prohibidas y sus argumentos cumplen los predicados. Las aserciones de contenido incluyen el formato de cada respuesta: sin Markdown, sin identificadores internos y con una longitud razonable.',
  ];
}

// Escenarios aprobados en una ejecución, con su resultado vigente o el guardado en previous.
function executionScenarioRate(report, number) {
  const results = [];
  for (const scenario of report.scenarios) {
    if (scenario.execution === number) results.push(scenario.passed);
    for (const previous of scenario.previous) {
      if (previous.execution === number) results.push(previous.passedRuns === previous.totalRuns);
    }
  }
  return rate(results.filter(Boolean).length, results.length);
}

function usageSection(report) {
  const { usage, cost } = report;
  const lines = [
    '## Consumo y costo estimado',
    '',
    table(
      ['Concepto', 'Cantidad', 'Costo (USD)'],
      [
        ['Llamadas al modelo', formatNumber(usage.modelCalls), ''],
        [
          'Tokens de entrada (incluye caché)',
          `${formatNumber(usage.inputTokens)} (caché: ${formatNumber(usage.cachedInputTokens)})`,
          '',
        ],
        [
          'Tokens de salida (incluye razonamiento)',
          `${formatNumber(usage.outputTokens)} (razonamiento: ${formatNumber(usage.reasoningTokens)})`,
          '',
        ],
        [`Modelo \`${report.model}\``, '', formatUsd(cost.languageModel)],
        [
          `Embeddings \`${report.embeddingModel}\``,
          `${formatNumber(usage.embeddingCalls)} solicitudes, ${formatNumber(usage.embeddingTokens)} tokens`,
          formatUsd(cost.embeddings),
        ],
        ['Total', '', formatUsd(cost.total)],
      ],
    ),
    '',
    `Precios por millón de tokens: ${describePricing(report.pricing)}.`,
  ];

  if (report.executions.length > 1) {
    lines.push(
      '',
      'El consumo suma todas las ejecuciones del reporte:',
      '',
      table(
        ['#', 'Inicio', 'Prompt', 'Escenarios aprobados', 'Llamadas al modelo', 'Costo (USD)'],
        report.executions.map((execution) => [
          String(execution.number),
          formatDate(execution.startedAt),
          execution.promptVersion,
          formatRate(executionScenarioRate(report, execution.number)),
          formatNumber(execution.usage.modelCalls),
          formatUsd(execution.cost.total),
        ]),
      ),
    );
  }
  return lines;
}

function scenariosSection(report) {
  return [
    '## Resultados por escenario',
    '',
    table(
      ['Escenario', 'Categoría', 'Resultado', 'Herramientas', 'Contenido', 'Efectos', 'Prompt'],
      report.scenarios.map((scenario) => {
        const assertions = scenario.runs.flatMap(runAssertions);
        return [
          `\`${scenario.id}\` ${escapeMarkdown(scenario.title)}`,
          CATEGORY_LABELS[scenario.category] ?? scenario.category,
          statusLabel(scenario),
          categoryCount(assertions, CATEGORIES.tools),
          categoryCount(assertions, CATEGORIES.content),
          categoryCount(assertions, CATEGORIES.effects),
          scenario.promptVersion,
        ];
      }),
    ),
  ];
}

function failuresSection(report) {
  const failed = report.scenarios.filter((scenario) => !scenario.passed);
  const lines = ['## Fallos', ''];
  if (failed.length === 0) return [...lines, 'Ningún escenario falló.'];
  for (const scenario of failed) {
    lines.push(`- \`${scenario.id}\`:`);
    for (const failure of listFailures(scenario)) lines.push(`  - ${escapeMarkdown(failure)}`);
  }
  return lines;
}

function turnLines(turn, defaultAt) {
  const replies = turn.replies.map((reply) => `«${transcriptText(reply)}»`).join(' + ');
  const used = turn.tools.length
    ? turn.tools.map((tool) => codeSpan(describeToolCall(tool))).join(', ')
    : 'ninguna';
  const failures = failureReasons(turn.assertions);
  const passedCount = turn.assertions.filter((assertion) => assertion.pass).length;
  const time = turn.at === new Date(defaultAt).toISOString() ? '' : ` · ${formatDate(turn.at)}`;
  return [
    `**Turno ${turn.index}** ${turn.passed ? '✔' : '✘'} (${passedCount}/${turn.assertions.length} aserciones${time})`,
    '',
    `- Cliente: «${transcriptText(turn.user)}»`,
    `- Asistente: ${replies || 'sin respuesta'}`,
    `- Herramientas esperadas: ${describeExpectedTools(turn.expected, codeSpan)}`,
    `- Herramientas usadas: ${used}`,
    ...(failures ? [`- Fallos: ${escapeMarkdown(failures)}`] : []),
    '',
  ];
}

function scenarioDetail(scenario, defaultAt) {
  const shown = scenario.runs.find((run) => !run.passed) ?? scenario.runs.at(-1);
  const lines = [
    `### ${scenario.passed ? '✔' : '✘'} \`${scenario.id}\`: ${escapeMarkdown(scenario.title)}`,
    '',
  ];
  if (scenario.runs.length > 1) {
    lines.push(
      `Ejecuciones aprobadas: ${scenario.passedRuns}/${scenario.runs.length}. Se muestra ${shown.passed ? 'la última' : 'la primera que falló'}.`,
      '',
    );
  }
  for (const turn of shown.turns) lines.push(...turnLines(turn, defaultAt));
  if (shown.effects.length > 0) {
    const effects = shown.effects
      .map((assertion) => `${assertion.pass ? '✔' : '✘'} ${describeFailure(assertion)}`)
      .join('; ');
    lines.push(`Efectos en la base: ${escapeMarkdown(effects)}.`, '');
  }
  lines.push(
    `Consumo: ${shown.usage.modelCalls} llamadas al modelo, ${formatNumber(shown.usage.inputTokens)} tokens de entrada y ${formatNumber(shown.usage.outputTokens)} de salida.`,
    '',
  );
  for (const previous of scenario.previous) {
    const result = previous.passedRuns === previous.totalRuns ? 'aprobado' : 'falló';
    const failures = previous.failures.length ? `: ${previous.failures.join('; ')}` : '';
    lines.push(
      `Ejecución anterior ${previous.execution} (prompt ${previous.promptVersion}): ${result}${escapeMarkdown(failures)}.`,
      '',
    );
  }
  return lines;
}

function detailSection(report) {
  return [
    '## Detalle por escenario',
    '',
    'Transcripción resumida de cada turno; las respuestas largas se acortan y sus líneas se separan con «·».',
    '',
    ...report.scenarios.flatMap((scenario) => scenarioDetail(scenario, report.defaultAt)),
  ];
}

function analysisSection(analysis) {
  return ['## Análisis', '', analysis.trim()];
}

/**
 * Reporte en Markdown, en español, a partir del reporte en JSON. analysis es un texto en Markdown
 * escrito a mano que se incluye tal cual después de los fallos.
 */
export function renderMarkdownReport(report, { analysis } = {}) {
  const sections = [
    headerSection(report),
    summarySection(report),
    usageSection(report),
    scenariosSection(report),
    failuresSection(report),
    ...(analysis?.trim() ? [analysisSection(analysis)] : []),
    detailSection(report),
  ];
  return `${sections.map((lines) => lines.join('\n').trimEnd()).join('\n\n')}\n`;
}
