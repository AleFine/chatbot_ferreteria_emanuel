import { createQdrantCollection } from '../../../shared/vector/qdrant-collection.js';

export const FAQ_COLLECTION = 'faq_knowledge';

export function createQdrantFaqIndex({ client, dimensions, collectionPrefix = '' }) {
  const collection = createQdrantCollection(client, {
    name: `${collectionPrefix}${FAQ_COLLECTION}`,
    dimensions,
    payloadIndexes: { category: 'keyword' },
  });

  // Recibe { id, vector, contentHash, fields: { category, question, answer } }.
  async function upsert(entries) {
    await collection.upsert(
      entries.map(({ id, vector, contentHash, fields }) => ({
        id,
        vector,
        payload: {
          faq_id: id,
          category: fields.category,
          question: fields.question,
          answer: fields.answer,
          content_hash: contentHash,
        },
      })),
    );
  }

  async function search(vector, { limit, minScore }) {
    const points = await collection.query(vector, { limit, minScore });
    return points.map(({ payload, score }) => ({
      faqId: payload.faq_id,
      category: payload.category,
      question: payload.question,
      answer: payload.answer,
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
