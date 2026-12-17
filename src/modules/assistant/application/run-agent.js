import { performance } from 'node:perf_hooks';
import { redactPersonalData } from '../../../shared/privacy/personal-data.js';
import { MODEL_UNAVAILABLE_REPLY, TOOL_LIMIT_REPLY } from '../domain/replies.js';
import { TOOL_ERROR_CODES } from '../tools/tool-registry.js';

export const AGENT_STATUS = Object.freeze({
  completed: 'completed',
  modelError: 'model_error',
  emptyResponse: 'empty_response',
  toolRoundsExceeded: 'tool_rounds_exceeded',
});

function emptyUsage() {
  return {
    modelCalls: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
  };
}

function addUsage(total, usage = {}) {
  total.modelCalls += 1;
  for (const key of Object.keys(total)) {
    if (key !== 'modelCalls') total[key] += usage[key] ?? 0;
  }
}

/**
 * Loop del agente: modelo → herramientas → modelo, hasta obtener una respuesta de texto.
 * El modelo decide qué herramientas usar; las de una misma respuesta se ejecutan en paralelo.
 * Nunca lanza por fallos del modelo o de las herramientas: devuelve un texto de contingencia.
 *
 * run({ instructions, messages, context, cacheKey }) → { text, status, trace, usage }
 */
export function createRunAgent({ languageModel, toolRegistry, maxToolRounds, logger }) {
  async function executeToolCall(call, context) {
    const startedAt = performance.now();
    const outcome = await toolRegistry.invoke(call, context);
    const durationMs = Math.round(performance.now() - startedAt);

    // Los argumentos pueden traer nombre, celular y dirección: al log van sin esos datos.
    const logFields = {
      tool: call.name,
      callId: call.callId,
      arguments: redactPersonalData(outcome.arguments),
      durationMs,
    };
    if (outcome.error) {
      const level = outcome.error.code === TOOL_ERROR_CODES.failed ? 'error' : 'warn';
      logger[level](
        { ...logFields, code: outcome.error.code, err: outcome.cause },
        `La herramienta ${call.name} devolvió un error al modelo: ${outcome.error.message}`,
      );
    } else {
      logger.debug(logFields, `Herramienta ${call.name} ejecutada`);
    }

    return {
      callId: call.callId,
      name: call.name,
      arguments: outcome.arguments,
      ...(outcome.error ? { error: outcome.error } : { result: outcome.result }),
      durationMs,
    };
  }

  function toToolResult(entry) {
    const output = entry.error ? { error: entry.error } : entry.result;
    return { callId: entry.callId, output: JSON.stringify(output) };
  }

  async function run({ instructions, messages, context, cacheKey }) {
    const trace = [];
    const usage = emptyUsage();
    const steps = [];
    const finish = (status, text) => ({ text, status, trace, usage });

    for (let round = 0; ; round += 1) {
      let response;
      try {
        response = await languageModel.generate({
          instructions,
          messages,
          tools: toolRegistry.definitions,
          steps,
          cacheKey,
        });
      } catch (err) {
        logger.error(
          { err, round },
          'El modelo de lenguaje no respondió; se envía un mensaje de contingencia',
        );
        return finish(AGENT_STATUS.modelError, MODEL_UNAVAILABLE_REPLY);
      }
      addUsage(usage, response.usage);

      if (response.toolCalls.length === 0) {
        if (response.text) return finish(AGENT_STATUS.completed, response.text);
        logger.warn(
          { round, status: response.status, incompleteReason: response.incompleteReason },
          'El modelo no devolvió texto; se envía un mensaje de contingencia',
        );
        return finish(AGENT_STATUS.emptyResponse, MODEL_UNAVAILABLE_REPLY);
      }

      if (round >= maxToolRounds) {
        logger.warn(
          { maxToolRounds, pendingTools: response.toolCalls.map((call) => call.name) },
          'Se alcanzó el máximo de rondas de herramientas; se envía un mensaje de contingencia',
        );
        return finish(AGENT_STATUS.toolRoundsExceeded, TOOL_LIMIT_REPLY);
      }

      const entries = await Promise.all(
        response.toolCalls.map((call) => executeToolCall(call, context)),
      );
      trace.push(...entries);
      steps.push({ output: response.output, toolResults: entries.map(toToolResult) });
    }
  }

  return run;
}
