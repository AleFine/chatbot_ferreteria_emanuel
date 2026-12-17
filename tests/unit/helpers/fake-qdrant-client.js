// Cliente de Qdrant falso que registra las escrituras y responde las consultas con queryPoints.
export function createFakeQdrantClient({ queryPoints = [], queryError } = {}) {
  const calls = { upsert: [], query: [], delete: [] };

  return {
    calls,
    async upsert(name, request) {
      calls.upsert.push({ name, ...request });
    },
    async delete(name, request) {
      calls.delete.push({ name, ...request });
    },
    async query(name, request) {
      calls.query.push({ name, ...request });
      if (queryError) throw queryError;
      return { points: queryPoints };
    },
  };
}
