import { createQdrantCollection } from '../../../shared/vector/qdrant-collection.js';

export const PRODUCT_COLLECTION = 'product_catalog';

// Solo guarda datos estables del producto; precio y stock se leen siempre de MySQL.
export function createQdrantProductIndex({ client, dimensions, collectionPrefix = '' }) {
  const collection = createQdrantCollection(client, {
    name: `${collectionPrefix}${PRODUCT_COLLECTION}`,
    dimensions,
  });

  // Recibe { id, vector, contentHash, fields: { name } }.
  async function upsert(entries) {
    await collection.upsert(
      entries.map(({ id, vector, contentHash, fields }) => ({
        id,
        vector,
        payload: { product_id: id, name: fields.name, content_hash: contentHash },
      })),
    );
  }

  async function search(vector, { limit, minScore }) {
    const points = await collection.query(vector, {
      limit,
      minScore,
      withPayload: ['product_id', 'name'],
    });
    return points.map(({ payload, score }) => ({
      productId: payload.product_id,
      name: payload.name,
      score,
    }));
  }

  return {
    collectionName: collection.name,
    ensure: collection.ensure,
    listContentHashes: collection.listContentHashes,
    upsert,
    remove: collection.deleteByIds,
    search,
  };
}
