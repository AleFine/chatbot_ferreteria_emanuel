// Índice vectorial en memoria con el contrato de los adaptadores de Qdrant.
export function createFakeVectorIndex({ hashes = new Map(), searchResults = [] } = {}) {
  const points = new Map(hashes);
  const calls = { ensure: 0, upserted: [], removed: [], searches: [] };

  return {
    calls,
    points,
    async ensure() {
      calls.ensure += 1;
      return { created: false };
    },
    async listContentHashes() {
      return new Map(points);
    },
    async upsert(entries) {
      calls.upserted.push(...entries);
      for (const entry of entries) points.set(entry.id, entry.contentHash);
    },
    async remove(ids) {
      calls.removed.push(...ids);
      for (const id of ids) points.delete(id);
    },
    async search(vector, options) {
      calls.searches.push({ vector, options });
      return searchResults;
    },
  };
}
