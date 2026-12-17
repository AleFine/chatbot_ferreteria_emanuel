const ZERO_USAGE = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  totalTokens: 0,
};

let callCounter = 0;

// Llamada a herramienta como la devuelve el puerto languageModel; args puede ser un objeto o un texto crudo.
export function toolCall(name, args, callId = `call_${(callCounter += 1)}`) {
  return {
    callId,
    name,
    arguments: typeof args === 'string' ? args : JSON.stringify(args),
  };
}

export function toolCallsResponse(calls, usage = {}) {
  return {
    text: '',
    toolCalls: calls,
    output: [
      { type: 'reasoning', id: `rs_${calls[0].callId}`, summary: [], encrypted_content: 'cifrado' },
      ...calls.map(({ callId, name, arguments: args }) => ({
        type: 'function_call',
        call_id: callId,
        name,
        arguments: args,
      })),
    ],
    status: 'completed',
    incompleteReason: null,
    usage: { ...ZERO_USAGE, ...usage },
  };
}

export function textResponse(text, usage = {}) {
  return {
    text,
    toolCalls: [],
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }],
    status: 'completed',
    incompleteReason: null,
    usage: { ...ZERO_USAGE, ...usage },
  };
}

// Modelo falso que responde en orden según el guion y guarda una copia de cada solicitud.
// Un elemento del guion puede ser una respuesta, un Error que se lanza o una función de la solicitud.
export function createScriptedLanguageModel(script) {
  const requests = [];
  let position = 0;

  async function generate(request) {
    requests.push({ ...request, messages: [...request.messages], steps: [...request.steps] });
    const step = script[position];
    position += 1;
    if (step === undefined) throw new Error('El guion del modelo falso se agotó');
    if (step instanceof Error) throw step;
    return typeof step === 'function' ? step(request) : step;
  }

  return { requests, generate };
}
