import { z } from 'zod';

const MAX_QUERY_LENGTH = 150;

const NOT_FOUND_NOTE =
  'Ningún producto del catálogo coincide con la búsqueda: el producto no está en catálogo y no hay stock disponible.';

function toCompactProduct({ id, name, unit, price, stock, inStock }) {
  return { id, name, unit, price, stock, available: inStock };
}

export function createSearchProductsTool({ searchProducts }) {
  return {
    name: 'search_products',
    description: [
      'Busca productos en el catálogo de Ferretería Emanuel y devuelve, de cada coincidencia, su id, nombre, unidad de venta, precio, stock y disponibilidad actuales.',
      'Úsala siempre que el cliente pregunte si vendemos algo, por precios, stock o disponibilidad, o describa una necesidad que se resuelve con un producto.',
      'Haz una llamada por cada producto distinto que pida el cliente.',
      'En un pedido, usa los ids que devuelve para check_availability y create_order.',
      'No la uses para horarios, pagos, entregas ni dudas técnicas generales (para eso está search_knowledge_base).',
      'Los resultados pueden incluir productos parecidos que no son lo pedido: usa solo los que correspondan.',
      'Si no devuelve productos, ese producto no está en el catálogo: nunca inventes productos, precios ni stock.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Nombre genérico de un solo producto, en singular y sin cantidades ni precios. Ejemplos: "taladro", "cemento", "pintura látex". Si el cliente describe un uso, deduce el producto: para "algo para hacer huecos en la pared" usa "taladro"; para "algo para medir" usa "cinta métrica".',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({ query: z.string().trim().min(1).max(MAX_QUERY_LENGTH) }),

    async execute({ query }) {
      const products = await searchProducts(query);
      if (products.length === 0) return { found: false, products: [], note: NOT_FOUND_NOTE };
      return { found: true, products: products.map(toCompactProduct) };
    },

    summarize({ query }, result) {
      if (!result?.found) return `"${query}" → sin resultados (no está en catálogo)`;
      const products = result.products.map(
        ({ id, name, unit, price, stock }) =>
          `#${id} ${name}, ${price} por ${unit}, stock ${stock}`,
      );
      return `"${query}" → ${products.join('; ')}`;
    },
  };
}
