import { parseSearchQuery } from '../../../shared/search-query.js';

// Devuelve las FAQ más parecidas a la consulta: [{ faqId, category, question, answer, score }].
export function createSearchKnowledgeBase({ embedder, faqIndex, limit, minScore }) {
  return async function searchKnowledgeBase(query) {
    const text = parseSearchQuery(query);
    const [vector] = await embedder.embed([text]);
    return faqIndex.search(vector, { limit, minScore });
  };
}
