import { AppError } from '../errors/index.js';

const DISTANCE = 'Cosine';
const SCROLL_PAGE_SIZE = 256;
const UPSERT_BATCH_SIZE = 128;

function chunk(items, size) {
  const chunks = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

// Operaciones comunes sobre una colección de Qdrant con un único vector anónimo y distancia coseno.
export function createQdrantCollection(client, { name, dimensions, payloadIndexes = {} }) {
  // Traduce el 404 de Qdrant a un error que indica cómo crear la colección.
  async function withExistingCollection(operation) {
    try {
      return await operation();
    } catch (err) {
      if (err?.status === 404) {
        throw new AppError(
          `La colección "${name}" no existe en Qdrant; ejecuta npm run kb:index para crearla`,
          { code: 'VECTOR_COLLECTION_NOT_FOUND', cause: err },
        );
      }
      throw err;
    }
  }

  async function create() {
    try {
      await client.createCollection(name, { vectors: { size: dimensions, distance: DISTANCE } });
      return true;
    } catch (err) {
      // Otro proceso pudo crearla entre la consulta y la creación.
      if ((await client.collectionExists(name)).exists) return false;
      throw err;
    }
  }

  function assertVectorConfig(info) {
    const vectors = info.config?.params?.vectors ?? {};
    if (vectors.size === dimensions && vectors.distance === DISTANCE) return;

    throw new AppError(
      `La colección "${name}" ya existe con vectores de dimensión ${vectors.size ?? 'desconocida'} ` +
        `y distancia ${vectors.distance ?? 'desconocida'}, pero se esperaba dimensión ${dimensions} ` +
        `y distancia ${DISTANCE}. Elimínala o ajusta EMBEDDING_DIMENSIONS y vuelve a indexar`,
      { code: 'VECTOR_COLLECTION_MISMATCH' },
    );
  }

  // Crea la colección y sus índices de payload si faltan; falla si existe con otra configuración.
  async function ensure() {
    const { exists } = await client.collectionExists(name);
    const created = exists ? false : await create();

    const info = await client.getCollection(name);
    assertVectorConfig(info);

    const existingIndexes = info.payload_schema ?? {};
    for (const [field, schema] of Object.entries(payloadIndexes)) {
      if (existingIndexes[field]) continue;
      await client.createPayloadIndex(name, {
        field_name: field,
        field_schema: schema,
        wait: true,
      });
    }

    return { created };
  }

  // Devuelve un Map de id de punto → content_hash con todos los puntos de la colección.
  async function listContentHashes() {
    const hashes = new Map();
    let offset;
    do {
      const page = await withExistingCollection(() =>
        client.scroll(name, {
          limit: SCROLL_PAGE_SIZE,
          offset,
          with_payload: ['content_hash'],
          with_vector: false,
        }),
      );
      for (const point of page.points) hashes.set(point.id, point.payload?.content_hash);
      offset = page.next_page_offset ?? undefined;
    } while (offset !== undefined);
    return hashes;
  }

  async function upsert(points) {
    for (const batch of chunk(points, UPSERT_BATCH_SIZE)) {
      await withExistingCollection(() => client.upsert(name, { wait: true, points: batch }));
    }
  }

  async function deleteByIds(ids) {
    if (ids.length === 0) return;
    await withExistingCollection(() => client.delete(name, { wait: true, points: ids }));
  }

  // Busca los puntos más cercanos; minScore descarta los de menor similitud.
  async function query(vector, { limit, minScore, withPayload = true }) {
    const { points } = await withExistingCollection(() =>
      client.query(name, {
        query: vector,
        limit,
        score_threshold: minScore,
        with_payload: withPayload,
      }),
    );
    return points;
  }

  return { name, ensure, listContentHashes, upsert, deleteByIds, query };
}
