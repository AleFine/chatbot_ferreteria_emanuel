import { formatSoles } from '../../../shared/money.js';

function toCatalogEntry({ id, name, unit, priceCents, stock }) {
  return {
    id,
    name,
    unit,
    priceCents,
    price: formatSoles(priceCents),
    stock,
    inStock: stock > 0,
  };
}

// Productos activos en orden de id, con precio y stock leídos de MySQL en cada consulta.
export function createListCatalog({ productRepository }) {
  return async function listCatalog() {
    const products = await productRepository.findAll({ onlyActive: true });
    return products.map(toCatalogEntry);
  };
}
