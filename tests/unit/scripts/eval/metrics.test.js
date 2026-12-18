import { describe, expect, it } from 'vitest';
import {
  computeMetrics,
  emptyUsage,
  estimateCost,
  PRICING_USD_PER_MILLION,
  rate,
  sumCosts,
  sumUsage,
} from '../../../../scripts/lib/eval/metrics.js';

const pass = (category) => ({ category, label: category, pass: true });
const fail = (category) => ({ category, label: category, pass: false });

function run(turns, effects = []) {
  const passed = [...turns.flat(), ...effects].every((assertion) => assertion.pass);
  return { passed, turns: turns.map((assertions) => ({ assertions })), effects };
}

describe('sumUsage', () => {
  it('suma los consumos y trata los campos ausentes como cero', () => {
    expect(
      sumUsage([
        { modelCalls: 2, inputTokens: 100, cachedInputTokens: 40, outputTokens: 10 },
        { embeddingCalls: 1, embeddingTokens: 7 },
        undefined,
      ]),
    ).toEqual({
      ...emptyUsage(),
      modelCalls: 2,
      inputTokens: 100,
      cachedInputTokens: 40,
      outputTokens: 10,
      embeddingCalls: 1,
      embeddingTokens: 7,
    });
  });
});

describe('estimateCost', () => {
  const usage = {
    ...emptyUsage(),
    inputTokens: 2_000_000,
    cachedInputTokens: 500_000,
    outputTokens: 1_000_000,
    embeddingTokens: 1_000_000,
  };
  const models = { model: 'gpt-6-luna', embeddingModel: 'text-embedding-3-small' };

  it('usa los precios configurados por millón de tokens', () => {
    expect(PRICING_USD_PER_MILLION['gpt-6-luna']).toEqual({
      input: 0.1,
      cachedInput: 0.1,
      output: 0.5,
    });
    expect(PRICING_USD_PER_MILLION['text-embedding-3-small']).toEqual({ input: 0.02 });
    expect(estimateCost(usage, models)).toEqual({
      languageModel: 0.7,
      embeddings: 0.02,
      total: 0.72,
    });
  });

  it('cobra los tokens en caché con su propio precio si se configura', () => {
    const pricing = {
      'gpt-6-luna': { input: 0.1, cachedInput: 0.01, output: 0.5 },
      'text-embedding-3-small': { input: 0.02 },
    };

    expect(estimateCost(usage, models, pricing).languageModel).toBeCloseTo(0.655, 10);
  });

  it('devuelve null para un modelo sin precio', () => {
    expect(estimateCost(usage, { ...models, model: 'otro-modelo' })).toEqual({
      languageModel: null,
      embeddings: 0.02,
      total: null,
    });
  });
});

describe('sumCosts', () => {
  it('suma los costos y propaga los desconocidos', () => {
    expect(
      sumCosts([
        { languageModel: 0.1, embeddings: 0.01, total: 0.11 },
        { languageModel: 0.2, embeddings: 0.02, total: 0.22 },
      ]),
    ).toEqual({ languageModel: 0.3, embeddings: 0.03, total: 0.33 });
    expect(sumCosts([{ languageModel: null, embeddings: 0, total: null }]).total).toBeNull();
  });
});

describe('computeMetrics', () => {
  it('calcula escenarios, decisiones de herramientas por turno, contenido y efectos', () => {
    const scenarios = [
      { runs: [run([[pass('tools'), pass('content')]], [pass('effects')])] },
      {
        runs: [
          run(
            [
              [pass('tools'), fail('tools'), pass('content')],
              [pass('content'), fail('content')],
            ],
            [fail('effects')],
          ),
        ],
      },
    ];

    expect(computeMetrics(scenarios)).toEqual({
      scenarios: rate(1, 2),
      runs: rate(1, 2),
      toolDecisions: rate(1, 2),
      toolAssertions: rate(2, 3),
      content: rate(3, 4),
      effects: rate(1, 2),
    });
  });

  it('aprueba un escenario solo si todas sus ejecuciones aprueban', () => {
    const metrics = computeMetrics([{ runs: [run([[pass('tools')]]), run([[fail('tools')]])] }]);

    expect(metrics.scenarios).toEqual(rate(0, 1));
    expect(metrics.runs).toEqual(rate(1, 2));
  });

  it('devuelve porcentajes nulos sin aserciones', () => {
    expect(rate(0, 0)).toEqual({ passed: 0, total: 0, percent: null });
    expect(rate(1, 4).percent).toBe(25);
  });
});
