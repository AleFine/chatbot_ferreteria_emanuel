import { createHash } from 'node:crypto';

// Cambia si cambia el texto embebido, los campos guardados en el payload o el modelo de embeddings.
export function contentHash({ model, dimensions, text, fields }) {
  return createHash('sha256')
    .update(JSON.stringify([model, dimensions, text, fields]))
    .digest('hex');
}

// Sincroniza un índice vectorial con los documentos { id, text, fields } vigentes: embebe solo
// los nuevos o modificados (todos con force) y elimina los puntos sin documento.
export async function syncVectorIndex({ documents, index, embedder, force = false }) {
  await index.ensure();
  const indexedHashes = await index.listContentHashes();

  const hashed = documents.map((doc) => ({
    ...doc,
    contentHash: contentHash({
      model: embedder.model,
      dimensions: embedder.dimensions,
      text: doc.text,
      fields: doc.fields,
    }),
  }));
  const changed = force
    ? hashed
    : hashed.filter((doc) => indexedHashes.get(doc.id) !== doc.contentHash);

  if (changed.length > 0) {
    const vectors = await embedder.embed(changed.map((doc) => doc.text));
    await index.upsert(changed.map((doc, position) => ({ ...doc, vector: vectors[position] })));
  }

  const currentIds = new Set(documents.map((doc) => doc.id));
  const orphanIds = [...indexedHashes.keys()].filter((id) => !currentIds.has(id));
  await index.remove(orphanIds);

  return {
    indexed: changed.length,
    unchanged: documents.length - changed.length,
    removed: orphanIds.length,
  };
}
