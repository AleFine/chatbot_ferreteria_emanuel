export function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// fetch falso que responde en orden según el guion y registra cada solicitud.
// Un elemento del guion puede ser { status, body }, un Error que se lanza o una función (url, init).
export function createFakeFetch(script = []) {
  const requests = [];
  let position = 0;

  async function fetch(url, init = {}) {
    requests.push({
      url: new URL(url),
      method: init.method,
      headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body),
      signal: init.signal,
    });
    const step = script[position] ?? { status: 200, body: { success: true } };
    position += 1;
    if (step instanceof Error) throw step;
    if (typeof step === 'function') return step(url, init);
    return jsonResponse(step.status ?? 200, step.body);
  }

  return { fetch, requests };
}
