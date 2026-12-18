import { performance } from 'node:perf_hooks';
import { evaluateEffects, evaluateTurn } from './expectations.js';
import { emptyUsage, sumUsage } from './metrics.js';

export const EVAL_CHANNEL = 'eval';

// Reloj que el arnés fija antes de cada turno.
export function createManualClock(initial) {
  let current = new Date(initial);
  return {
    now: () => current,
    set(instant) {
      current = new Date(instant);
    },
  };
}

function toToolObservation({ name, arguments: args, result, error }, summarizeTool) {
  return {
    name,
    arguments: args,
    ...(error ? { error } : { result }),
    ...(summarizeTool && { summary: summarizeTool(name, { arguments: args, result, error }) }),
  };
}

function observe(result, summarizeTool) {
  const { agent } = result;
  return {
    replies: result.replies,
    modelCalled: agent !== null,
    status: agent?.status ?? null,
    tools: (agent?.trace ?? []).map((entry) => toToolObservation(entry, summarizeTool)),
    usage: agent ? { ...emptyUsage(), ...agent.usage } : emptyUsage(),
  };
}

// Herramientas esperadas del turno, sin los predicados, para el reporte.
function describeExpectation({ tools = [], forbiddenTools = [], noTools = false } = {}) {
  return { required: tools, forbidden: forbiddenTools, none: noTools };
}

function difference(after, before) {
  return {
    embeddingCalls: after.calls - before.calls,
    embeddingTokens: after.inputTokens - before.inputTokens,
  };
}

/**
 * Ejecuta un escenario turno a turno con handleIncomingMessage y evalúa sus expectativas y, al final,
 * los efectos en la base que devuelve readEffects({ channel, externalUserId }).
 * Cada turno usa la hora turn.at o, si no tiene, la del turno anterior (al inicio, scenario.at o
 * defaultAt). embeddingUsage() devuelve el consumo acumulado de embeddings { calls, inputTokens }.
 */
export async function runScenario(
  scenario,
  {
    handleIncomingMessage,
    clock,
    readEffects,
    externalUserId,
    defaultAt,
    systemPrompt,
    summarizeTool,
    channel = EVAL_CHANNEL,
    embeddingUsage = () => ({ calls: 0, inputTokens: 0 }),
  },
) {
  const startedAt = performance.now();
  const embeddingsBefore = embeddingUsage();
  let instant = scenario.at ?? defaultAt;
  const turns = [];

  for (const [position, turn] of scenario.turns.entries()) {
    instant = turn.at ?? instant;
    clock.set(instant);
    const turnStartedAt = performance.now();

    let observation;
    try {
      const result = await handleIncomingMessage({
        channel,
        externalUserId,
        text: turn.user,
        externalMessageId: `${externalUserId}-${position + 1}`,
        event: 'message',
      });
      observation = observe(result, summarizeTool);
    } catch (err) {
      observation = { ...observe({ replies: [], agent: null }), error: err.message };
    }

    const assertions = evaluateTurn(turn.expect, observation, { systemPrompt });
    turns.push({
      index: position + 1,
      at: clock.now().toISOString(),
      user: turn.user,
      expected: describeExpectation(turn.expect),
      ...observation,
      durationMs: Math.round(performance.now() - turnStartedAt),
      assertions,
      passed: assertions.every((assertion) => assertion.pass),
    });
  }

  const snapshot = await readEffects({ channel, externalUserId });
  const effects = evaluateEffects(scenario.effects, snapshot);
  const usage = sumUsage([
    ...turns.map((turn) => turn.usage),
    difference(embeddingUsage(), embeddingsBefore),
  ]);

  return {
    passed: turns.every((turn) => turn.passed) && effects.every((assertion) => assertion.pass),
    turns,
    effects,
    usage,
    durationMs: Math.round(performance.now() - startedAt),
  };
}
