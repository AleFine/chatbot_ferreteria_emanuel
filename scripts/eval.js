import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as prettier from 'prettier';
import { loadConfig } from '../src/config/env.js';
import { buildContainer } from '../src/container.js';
import {
  buildSystemPrompt,
  SYSTEM_PROMPT_VERSION,
} from '../src/modules/assistant/prompts/system-prompt.js';
import { assertOpenAIConfigured } from '../src/shared/ai/openai-client.js';
import { DEFAULT_AT, SCENARIOS } from '../tests/eval/scenarios.js';
import {
  createEffectsReader,
  evalEnvironment,
  resetDatabase,
  restoreSeedData,
  stockBySku,
  verifyVectorCatalog,
} from './lib/eval/environment.js';
import {
  buildReport,
  mergeReports,
  renderMarkdownReport,
  summaryLines,
  toConsoleRows,
} from './lib/eval/report.js';
import { createManualClock, EVAL_CHANNEL, runScenario } from './lib/eval/scenario-runner.js';

const USAGE =
  'npm run eval -- [--scenario=<id>]... [--runs=N] [--report=<ruta>] [--merge | --render-only]';
const DEFAULT_REPORT = 'docs/evaluation/report.md';
// Análisis escrito a mano que el reporte incluye si existe junto a él.
const ANALYSIS_FILE = 'analysis.md';
const MAX_RUNS = 10;

function print(text = '') {
  process.stdout.write(`${text}\n`);
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

function readOptions() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        scenario: { type: 'string', multiple: true },
        runs: { type: 'string', default: '1' },
        report: { type: 'string', default: DEFAULT_REPORT },
        merge: { type: 'boolean', default: false },
        'render-only': { type: 'boolean', default: false },
      },
    }));
  } catch (err) {
    throw new Error(`${err.message}\nUso: ${USAGE}`, { cause: err });
  }

  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS) {
    throw new Error(`--runs debe ser un entero entre 1 y ${MAX_RUNS}\nUso: ${USAGE}`);
  }
  const ids = values.scenario ?? [];
  const unknown = ids.filter((id) => !SCENARIOS.some((scenario) => scenario.id === id));
  if (unknown.length > 0) {
    throw new Error(
      `Escenarios desconocidos: ${unknown.join(', ')}\n` +
        `Disponibles: ${SCENARIOS.map((scenario) => scenario.id).join(', ')}`,
    );
  }
  if (!values.report.endsWith('.md')) throw new Error('--report debe terminar en .md');
  if (values.merge && values['render-only']) {
    throw new Error(`--merge y --render-only no se pueden combinar\nUso: ${USAGE}`);
  }

  return {
    scenarios: ids.length > 0 ? SCENARIOS.filter((s) => ids.includes(s.id)) : SCENARIOS,
    runs,
    reportPath: path.resolve(values.report),
    merge: values.merge,
    renderOnly: values['render-only'],
  };
}

// Consumo acumulado de embeddings que informa el embedder.
function createEmbeddingMeter() {
  const totals = { calls: 0, inputTokens: 0 };
  return {
    record({ inputTokens }) {
      totals.calls += 1;
      totals.inputTokens += inputTokens;
    },
    read: () => ({ ...totals }),
  };
}

// Comprueba que Qdrant coincida con la base de pruebas y devuelve el stock inicial por SKU.
async function prepareCatalog(container) {
  const products = await container.repositories.products.findAll({ onlyActive: false });
  const faqs = await container.repositories.faqs.findAll();
  const problems = await verifyVectorCatalog({
    client: container.qdrantClient,
    collectionPrefix: container.config.qdrant.collectionPrefix,
    products,
    faqs,
  });
  if (problems.length > 0) {
    throw new Error(
      'Las colecciones de Qdrant no coinciden con la base de pruebas; revisa que ambas bases ' +
        'usen los mismos seeds y ejecuta npm run kb:index:\n' +
        problems.map((problem) => `  - ${problem}`).join('\n'),
    );
  }
  return stockBySku(products);
}

async function runSuite({ container, clock, meter, options, initialStock }) {
  const readEffects = createEffectsReader({ repositories: container.repositories, initialStock });
  const systemPrompt = buildSystemPrompt();
  const results = [];

  for (const scenario of options.scenarios) {
    const runs = [];
    for (let run = 1; run <= options.runs; run += 1) {
      await restoreSeedData(container.config.db);
      const result = await runScenario(scenario, {
        handleIncomingMessage: container.useCases.handleIncomingMessage,
        clock,
        readEffects,
        externalUserId: `eval-${randomUUID().slice(0, 8)}`,
        defaultAt: DEFAULT_AT,
        systemPrompt,
        summarizeTool: container.toolRegistry.summarize,
        channel: EVAL_CHANNEL,
        embeddingUsage: meter.read,
      });
      runs.push(result);

      const label = options.runs > 1 ? ` (ejecución ${run}/${options.runs})` : '';
      print(`\n${result.passed ? '✔' : '✘'} ${scenario.id}: ${scenario.title}${label}`);
      console.table(toConsoleRows(result));
    }
    results.push({ scenario, runs });
  }
  return results;
}

// Ruta relativa al proyecto si está dentro de él; si no, la absoluta.
function displayPath(filePath) {
  const relative = path.relative(process.cwd(), filePath);
  return relative.startsWith('..') ? filePath : relative;
}

async function readIfExists(filePath) {
  try {
    return await readFile(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function jsonPathOf(reportPath) {
  return reportPath.replace(/\.md$/, '.json');
}

async function writeMarkdown(report, reportPath) {
  const analysis = await readIfExists(path.join(path.dirname(reportPath), ANALYSIS_FILE));
  await writeFormatted(reportPath, renderMarkdownReport(report, { analysis }));
}

async function writeFormatted(filePath, content) {
  const config = await prettier.resolveConfig(filePath);
  await writeFile(filePath, await prettier.format(content, { ...config, filepath: filePath }));
}

async function writeReport(report, { reportPath, merge }) {
  const jsonPath = jsonPathOf(reportPath);
  let finalReport = report;
  if (merge) {
    const previous = await readIfExists(jsonPath);
    if (previous) finalReport = mergeReports(JSON.parse(previous), report);
  }

  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFormatted(jsonPath, JSON.stringify(finalReport));
  await writeMarkdown(finalReport, reportPath);
  return { finalReport, jsonPath };
}

// Regenera el Markdown desde el JSON, sin llamar al modelo.
async function renderOnly({ reportPath }) {
  const jsonPath = jsonPathOf(reportPath);
  const json = await readIfExists(jsonPath);
  if (!json) throw new Error(`No existe ${displayPath(jsonPath)}; ejecuta primero la evaluación`);
  await writeMarkdown(JSON.parse(json), reportPath);
  print(`Reporte regenerado: ${displayPath(reportPath)}`);
}

async function main() {
  const options = readOptions();
  if (options.renderOnly) {
    await renderOnly(options);
    return;
  }
  const config = loadConfig(evalEnvironment(process.env));
  assertOpenAIConfigured(config.openai);

  print(`Reiniciando la base de pruebas "${config.db.name}" con migraciones y seeds…`);
  await resetDatabase(config.db);

  const clock = createManualClock(DEFAULT_AT);
  const meter = createEmbeddingMeter();
  const container = buildContainer(config, { clock: clock.now, onEmbeddingUsage: meter.record });
  try {
    const initialStock = await prepareCatalog(container);
    print(
      `Modelo ${config.languageModel.model} (razonamiento ${config.languageModel.reasoningEffort}), ` +
        `prompt ${SYSTEM_PROMPT_VERSION}, ${options.scenarios.length} escenarios × ${options.runs}`,
    );

    const startedAt = new Date().toISOString();
    const results = await runSuite({ container, clock, meter, options, initialStock });
    const report = buildReport({
      startedAt,
      finishedAt: new Date().toISOString(),
      model: config.languageModel.model,
      reasoningEffort: config.languageModel.reasoningEffort,
      embeddingModel: config.embeddings.model,
      promptVersion: SYSTEM_PROMPT_VERSION,
      defaultAt: DEFAULT_AT,
      runsPerScenario: options.runs,
      results,
    });

    print('\nResumen de esta ejecución');
    for (const line of summaryLines(report)) print(`  ${line}`);

    const { finalReport, jsonPath } = await writeReport(report, options);
    if (finalReport !== report) {
      print('\nResumen del reporte combinado');
      for (const line of summaryLines(finalReport)) print(`  ${line}`);
    }
    print(`\nReporte: ${displayPath(options.reportPath)}`);
    print(`Datos: ${displayPath(jsonPath)}`);
  } finally {
    await container.close();
  }
}

try {
  await main();
} catch (err) {
  fail(`✘ ${err.message}`);
}
