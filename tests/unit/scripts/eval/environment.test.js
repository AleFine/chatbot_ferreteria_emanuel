import { describe, expect, it } from 'vitest';
import {
  createEffectsReader,
  evalEnvironment,
  stockBySku,
  verifyVectorCatalog,
} from '../../../../scripts/lib/eval/environment.js';

describe('evalEnvironment', () => {
  const env = { NODE_ENV: 'development', DB_NAME: 'ferreteria', DB_TEST_NAME: 'ferreteria_test' };

  it('apunta a la base de pruebas y reduce los logs a errores', () => {
    expect(evalEnvironment(env)).toEqual({
      ...env,
      DB_NAME: 'ferreteria_test',
      LOG_LEVEL: 'error',
    });
  });

  it.each([
    ['falta DB_TEST_NAME', { ...env, DB_TEST_NAME: ' ' }, /Define DB_TEST_NAME/],
    ['coincide con DB_NAME', { ...env, DB_TEST_NAME: 'ferreteria' }, /distinta de DB_NAME/],
    ['NODE_ENV es production', { ...env, NODE_ENV: 'production' }, /production/],
  ])('se niega a ejecutarse si %s', (_, input, message) => {
    expect(() => evalEnvironment(input)).toThrow(message);
  });
});

// Cliente de Qdrant falso que solo responde scroll, por páginas de un punto.
function scrollingClient(collections) {
  return {
    async scroll(name, { offset = 0, with_payload: fields }) {
      const payloads = collections[name];
      if (!payloads) throw Object.assign(new Error('Not found'), { status: 404 });
      const payload = payloads[offset];
      return {
        points: payload
          ? [{ payload: Object.fromEntries(fields.map((field) => [field, payload[field]])) }]
          : [],
        next_page_offset: offset + 1 < payloads.length ? offset + 1 : null,
      };
    },
  };
}

describe('verifyVectorCatalog', () => {
  const products = [
    { id: 1, sku: 'CEM', name: 'Cemento', stock: 10, isActive: true },
    { id: 2, sku: 'OLD', name: 'Descontinuado', stock: 0, isActive: false },
  ];
  const faqs = [{ id: 7, question: '¿Aceptan Yape?' }];

  it('no informa diferencias si ids y textos coinciden', async () => {
    const client = scrollingClient({
      eval_product_catalog: [{ product_id: 1, name: 'Cemento' }],
      eval_faq_knowledge: [{ faq_id: 7, question: '¿Aceptan Yape?' }],
    });

    await expect(
      verifyVectorCatalog({ client, collectionPrefix: 'eval_', products, faqs }),
    ).resolves.toEqual([]);
  });

  it('informa los ids faltantes, sobrantes o con otro texto', async () => {
    const client = scrollingClient({
      product_catalog: [
        { product_id: 1, name: 'Cemento Portland' },
        { product_id: 2, name: 'Descontinuado' },
      ],
      faq_knowledge: [],
    });

    const problems = await verifyVectorCatalog({ client, collectionPrefix: '', products, faqs });

    expect(problems).toEqual([
      'el producto #1 es "Cemento" en MySQL y "Cemento Portland" en Qdrant',
      'el producto #2 ("Descontinuado") está en Qdrant, pero no entre los registros activos de MySQL',
      'la FAQ #7 ("¿Aceptan Yape?") falta en Qdrant',
    ]);
  });

  it('pide indexar si falta una colección', async () => {
    const client = scrollingClient({});

    await expect(
      verifyVectorCatalog({ client, collectionPrefix: '', products, faqs }),
    ).rejects.toThrow(/Falta la colección product_catalog.*npm run kb:index/);
  });
});

describe('createEffectsReader', () => {
  const products = [
    { id: 1, sku: 'CEM', stock: 8 },
    { id: 5, sku: 'BRO', stock: 5 },
  ];
  const repositories = {
    products: { findAll: async () => products },
    customers: {
      findByChannelAndExternalId: async (channel, externalId) =>
        channel === 'eval' && externalId === 'eval-1' ? { id: 3 } : null,
    },
    orders: {
      list: async ({ customerId }) => ({
        orders:
          customerId === 3
            ? [
                {
                  code: 'FE-ABC234',
                  customerName: 'Ana Torres',
                  phone: '987654321',
                  deliveryAddress: 'Av. Los Olivos 123',
                  totalCents: 5700,
                  items: [
                    {
                      productId: 1,
                      productName: 'Cemento',
                      quantity: 2,
                      unitPriceCents: 2850,
                      subtotalCents: 5700,
                    },
                  ],
                },
              ]
            : [],
      }),
    },
    pendingQuestions: {
      list: async () => ({
        pendingQuestions: [
          { customerId: 3, question: '¿Tienen estacionamiento?' },
          { customerId: 4, question: '¿Hacen factura?' },
        ],
      }),
    },
  };
  const initialStock = { CEM: 10, BRO: 5 };

  it('lee los pedidos, el stock y las preguntas pendientes del cliente del escenario', async () => {
    const readEffects = createEffectsReader({ repositories, initialStock });

    await expect(readEffects({ channel: 'eval', externalUserId: 'eval-1' })).resolves.toEqual({
      orders: [
        {
          code: 'FE-ABC234',
          customerName: 'Ana Torres',
          phone: '987654321',
          deliveryAddress: 'Av. Los Olivos 123',
          total: 'S/ 57.00',
          items: [
            {
              sku: 'CEM',
              name: 'Cemento',
              quantity: 2,
              unitPrice: 'S/ 28.50',
              subtotal: 'S/ 57.00',
            },
          ],
        },
      ],
      stock: { CEM: 8, BRO: 5 },
      initialStock,
      pendingQuestions: [{ question: '¿Tienen estacionamiento?' }],
    });
  });

  it('devuelve solo el stock si el cliente no llegó a crearse', async () => {
    const readEffects = createEffectsReader({ repositories, initialStock });

    await expect(readEffects({ channel: 'eval', externalUserId: 'otro' })).resolves.toEqual({
      orders: [],
      stock: stockBySku(products),
      initialStock,
      pendingQuestions: [],
    });
  });
});
