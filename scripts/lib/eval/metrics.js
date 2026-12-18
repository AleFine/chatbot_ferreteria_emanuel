import { CATEGORIES } from './expectations.js';

const TOKENS_PER_PRICE_UNIT = 1_000_000;

/**
 * Precios en USD por millón de tokens. Los tokens en caché se cobran con cachedInput, que por
 * defecto es el precio de entrada normal: la estimación no asume descuento por caché.
 */
export const PRICING_USD_PER_MILLION = Object.freeze({
  'gpt-6-luna': Object.freeze({ input: 0.1, cachedInput: 0.1, output: 0.5 }),
  'text-embedding-3-small': Object.freeze({ input: 0.02 }),
});

export function emptyUsage() {
  return {
    modelCalls: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    embeddingCalls: 0,
    embeddingTokens: 0,
  };
}

// Suma una lista de consumos parciales; los campos ausentes cuentan como cero.
export function sumUsage(usages) {
  const total = emptyUsage();
  for (const usage of usages) {
    for (const key of Object.keys(total)) total[key] += usage?.[key] ?? 0;
  }
  return total;
}

function roundUsd(value) {
  return Math.round(value * 1e8) / 1e8;
}

/**
 * Costo estimado en USD: { languageModel, embeddings, total }. Un modelo sin precio configurado
 * devuelve null en su parte y en el total.
 */
export function estimateCost(usage, { model, embeddingModel }, pricing = PRICING_USD_PER_MILLION) {
  const modelPrice = pricing[model];
  const embeddingPrice = pricing[embeddingModel];

  let languageModel = null;
  if (modelPrice) {
    const cached = usage.cachedInputTokens;
    const uncached = usage.inputTokens - cached;
    const cachedPrice = modelPrice.cachedInput ?? modelPrice.input;
    languageModel = roundUsd(
      (uncached * modelPrice.input +
        cached * cachedPrice +
        usage.outputTokens * modelPrice.output) /
        TOKENS_PER_PRICE_UNIT,
    );
  }
  const embeddings = embeddingPrice
    ? roundUsd((usage.embeddingTokens * embeddingPrice.input) / TOKENS_PER_PRICE_UNIT)
    : null;
  const total =
    languageModel === null || embeddings === null ? null : roundUsd(languageModel + embeddings);

  return { languageModel, embeddings, total };
}

// Suma costos parciales; si alguno es desconocido, el total también lo es.
export function sumCosts(costs) {
  const sum = (key) =>
    costs.some((cost) => cost[key] === null)
      ? null
      : roundUsd(costs.reduce((total, cost) => total + cost[key], 0));
  return {
    languageModel: sum('languageModel'),
    embeddings: sum('embeddings'),
    total: sum('total'),
  };
}

export function rate(passed, total) {
  return { passed, total, percent: total === 0 ? null : (passed / total) * 100 };
}

function ofCategory(assertions, category) {
  return assertions.filter((assertion) => assertion.category === category);
}

/**
 * Métricas de un conjunto de escenarios [{ runs: [{ passed, turns: [{ assertions }], effects }] }]:
 * - scenarios: escenarios aprobados en todas sus ejecuciones;
 * - runs: ejecuciones aprobadas;
 * - toolDecisions: turnos con todas sus aserciones de herramientas cumplidas;
 * - toolAssertions, content y effects: aserciones cumplidas de cada categoría.
 */
export function computeMetrics(scenarios) {
  const runs = scenarios.flatMap((scenario) => scenario.runs);
  const turns = runs.flatMap((run) => run.turns);
  const turnAssertions = turns.flatMap((turn) => turn.assertions);
  const toolTurns = turns
    .map((turn) => ofCategory(turn.assertions, CATEGORIES.tools))
    .filter((assertions) => assertions.length > 0);
  const passedCount = (assertions) => assertions.filter((assertion) => assertion.pass).length;
  const toolAssertions = ofCategory(turnAssertions, CATEGORIES.tools);
  const contentAssertions = ofCategory(turnAssertions, CATEGORIES.content);
  const effectAssertions = runs.flatMap((run) => run.effects);

  return {
    scenarios: rate(
      scenarios.filter((scenario) => scenario.runs.every((run) => run.passed)).length,
      scenarios.length,
    ),
    runs: rate(runs.filter((run) => run.passed).length, runs.length),
    toolDecisions: rate(
      toolTurns.filter((assertions) => assertions.every((assertion) => assertion.pass)).length,
      toolTurns.length,
    ),
    toolAssertions: rate(passedCount(toolAssertions), toolAssertions.length),
    content: rate(passedCount(contentAssertions), contentAssertions.length),
    effects: rate(passedCount(effectAssertions), effectAssertions.length),
  };
}
