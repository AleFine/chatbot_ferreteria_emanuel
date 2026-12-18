import { z } from 'zod';

const EMPTY_CATALOG_NOTE = 'El catálogo no tiene productos activos en este momento.';

function toCompactProduct({ id, name, unit, price, inStock }) {
  return { id, name, unit, price, available: inStock };
}

export function createListCatalogTool({ listCatalog }) {
  return {
    name: 'list_catalog',
    description: [
      'Devuelve todos los productos activos del catálogo de Ferretería Emanuel con su id, nombre, unidad de venta, precio y disponibilidad actuales.',
      'Úsala cuando el cliente pregunte en general qué productos venden, pida ver el catálogo o pregunte por un tipo o categoría de productos (por ejemplo, herramientas, materiales de construcción, pinturas o iluminación).',
      'No la uses para un producto concreto ni para el precio o el stock de un producto específico (para eso está search_products), ni para horarios, pagos, entregas o dudas técnicas (para eso está search_knowledge_base).',
      'Si el cliente pregunta por una categoría, responde solo con los productos que correspondan.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({}),

    async execute() {
      const products = await listCatalog();
      if (products.length === 0) return { products: [], note: EMPTY_CATALOG_NOTE };
      return { products: products.map(toCompactProduct) };
    },

    summarize(_args, result) {
      if (!result?.products?.length) return 'catálogo sin productos activos';
      const products = result.products.map(
        ({ id, name, unit, price }) => `#${id} ${name}, ${price} por ${unit}`,
      );
      return `catálogo: ${products.join('; ')}`;
    },
  };
}
