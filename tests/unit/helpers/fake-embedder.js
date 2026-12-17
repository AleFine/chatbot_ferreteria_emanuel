// Embedder falso que registra cada llamada y devuelve un vector derivado de la longitud del texto.
export function createFakeEmbedder({ model = 'fake-model', dimensions = 2 } = {}) {
  const calls = [];

  async function embed(texts) {
    calls.push([...texts]);
    return texts.map((text) => [text.length, ...Array(dimensions - 1).fill(1)]);
  }

  return { model, dimensions, calls, embed };
}
