import { syncVectorIndex } from '../../../shared/vector/index-sync.js';

export function buildProductText({ name, description, searchTerms }) {
  return [name, description, searchTerms].filter(Boolean).join('\n');
}

// Sincroniza el índice de productos activos con MySQL y devuelve { indexed, unchanged, removed }.
export function createIndexProducts({ productRepository, productIndex, embedder }) {
  return async function indexProducts({ force = false } = {}) {
    const products = await productRepository.findAll({ onlyActive: true });
    const documents = products.map((product) => ({
      id: product.id,
      text: buildProductText(product),
      fields: { name: product.name },
    }));
    return syncVectorIndex({ documents, index: productIndex, embedder, force });
  };
}
