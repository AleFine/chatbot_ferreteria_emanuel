import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
import { translateOpenAIError } from './openai-errors.js';

// Con store: false el razonamiento solo se conserva si se reenvía cifrado dentro del turno.
const INCLUDE = ['reasoning.encrypted_content'];

function toInputMessage({ role, content, phase }) {
  return { type: 'message', role, content, ...(phase && { phase }) };
}

function toFunctionTool({ name, description, parameters }) {
  return { type: 'function', name, description, parameters, strict: true };
}

// Cada paso reenvía todos los items de salida (razonamiento incluido) y luego los resultados de sus llamadas.
function stepItems({ output, toolResults }) {
  return [
    ...output,
    ...toolResults.map(({ callId, output: result }) => ({
      type: 'function_call_output',
      call_id: callId,
      output: result,
    })),
  ];
}

function messageText(item) {
  return item.content
    .map((part) => (part.type === 'output_text' ? part.text : (part.refusal ?? '')))
    .join('');
}

// Prefiere la respuesta final; los mensajes de fase commentary son avances intermedios.
function extractText(response) {
  const messages = response.output.filter(
    (item) => item.type === 'message' && item.role === 'assistant',
  );
  const finalText = messages
    .filter((item) => item.phase !== 'commentary')
    .map(messageText)
    .join('\n')
    .trim();
  return finalText || (response.output_text ?? '').trim();
}

function extractToolCalls(response) {
  return response.output
    .filter((item) => item.type === 'function_call')
    .map((item) => ({ callId: item.call_id, name: item.name, arguments: item.arguments }));
}

function mapUsage(usage) {
  return {
    inputTokens: usage?.input_tokens ?? 0,
    cachedInputTokens: usage?.input_tokens_details?.cached_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    reasoningTokens: usage?.output_tokens_details?.reasoning_tokens ?? 0,
    totalTokens: usage?.total_tokens ?? 0,
  };
}

/**
 * Adaptador del puerto languageModel sobre la Responses API de OpenAI, sin estado en el servidor.
 *
 * generate({ instructions, messages, tools, steps, cacheKey }) recibe:
 * - messages: [{ role: 'user' | 'assistant' | 'developer', content, phase? }];
 * - tools: [{ name, description, parameters }] con JSON Schema estricto;
 * - steps: rondas previas del turno actual, [{ output, toolResults: [{ callId, output }] }].
 *
 * Devuelve { text, toolCalls: [{ callId, name, arguments }], output, status, usage }, donde output son
 * los items que deben reenviarse como steps[].output en la siguiente ronda.
 */
export function createOpenAILanguageModel({
  getClient,
  model,
  reasoningEffort,
  maxOutputTokens,
  verbosity = 'low',
}) {
  // La temperatura no se envía: los modelos de razonamiento no la admiten.
  function buildRequest({ instructions, messages, tools = [], steps = [], cacheKey }) {
    return {
      model,
      instructions,
      input: [...messages.map(toInputMessage), ...steps.flatMap(stepItems)],
      ...(tools.length > 0 && {
        tools: tools.map(toFunctionTool),
        tool_choice: 'auto',
        parallel_tool_calls: true,
      }),
      reasoning: { effort: reasoningEffort },
      text: { verbosity },
      max_output_tokens: maxOutputTokens,
      store: false,
      include: INCLUDE,
      ...(cacheKey && { prompt_cache_key: cacheKey }),
    };
  }

  async function generate(params) {
    const client = getClient();
    let response;
    try {
      response = await client.responses.create(buildRequest(params));
    } catch (err) {
      throw translateOpenAIError(err);
    }

    return {
      text: extractText(response),
      toolCalls: extractToolCalls(response),
      output: toResponseInputItems(response.output),
      status: response.status,
      incompleteReason: response.incomplete_details?.reason ?? null,
      usage: mapUsage(response.usage),
    };
  }

  return { model, generate };
}
