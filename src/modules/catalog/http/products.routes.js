import { Router } from 'express';
import { formatSoles } from '../../../shared/money.js';

function toProductResponse({ id, sku, name, description, unit, priceCents, stock, isActive }) {
  return {
    id,
    sku,
    name,
    description,
    unit,
    priceCents,
    price: formatSoles(priceCents),
    stock,
    isActive,
  };
}

// GET / → catálogo completo, activos e inactivos, con el stock leído de la base en cada consulta.
export function createProductsRouter({ products }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const catalog = await products.findAll({ onlyActive: false });
    res.json({ data: catalog.map(toProductResponse) });
  });

  return router;
}
