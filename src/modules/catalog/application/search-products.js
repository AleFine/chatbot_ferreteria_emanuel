import { formatSoles } from '../../../shared/money.js';
import { parseSearchQuery } from '../../../shared/search-query.js';

function toSearchResult(product, score) {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    description: product.description,
    unit: product.unit,
    priceCents: product.priceCents,
    price: formatSoles(product.priceCents),
    stock: product.stock,
    inStock: product.stock > 0,
    score,
  };
}

// Busca candidatos en el índice y completa precio y stock vigentes desde MySQL, en orden de score.
export function createSearchProducts({
  embedder,
  productIndex,
  productRepository,
  limit,
  minScore,
}) {
  return async function searchProducts(query) {
    const text = parseSearchQuery(query);
    const [vector] = await embedder.embed([text]);
    const candidates = await productIndex.search(vector, { limit, minScore });
    if (candidates.length === 0) return [];

    const products = await productRepository.findByIds(candidates.map((c) => c.productId));
    const activeById = new Map(
      products.filter((product) => product.isActive).map((product) => [product.id, product]),
    );

    return candidates
      .filter((candidate) => activeById.has(candidate.productId))
      .map((candidate) => toSearchResult(activeById.get(candidate.productId), candidate.score));
  };
}
