import { PRODUCT_COLLECTION } from '../../../src/modules/catalog/infrastructure/qdrant-product-index.js';
import { FAQ_COLLECTION } from '../../../src/modules/knowledge/infrastructure/qdrant-faq-index.js';
import {
  dropAllTables,
  migrate,
  seed,
  withMigrationConnection,
} from '../../../src/shared/db/migrator.js';
import { MAX_PAGE_SIZE } from '../../../src/shared/pagination.js';
import { formatSoles } from '../../../src/shared/money.js';

const SCROLL_PAGE_SIZE = 256;

// Tablas con datos de los clientes, en un orden compatible con las claves foráneas.
const CUSTOMER_DATA_TABLES = [
  'order_items',
  'orders',
  'pending_questions',
  'messages',
  'conversations',
  'customers',
];

/**
 * Configuración de la evaluación: usa la base de pruebas (DB_TEST_NAME), nunca la de desarrollo.
 * Lanza un error si falta DB_TEST_NAME, si coincide con DB_NAME o si NODE_ENV es production.
 */
export function evalEnvironment(env) {
  const testDbName = env.DB_TEST_NAME?.trim();
  if (!testDbName) {
    throw new Error('Define DB_TEST_NAME: la evaluación usa la base de datos de pruebas');
  }
  if (testDbName === env.DB_NAME?.trim()) {
    throw new Error(
      'DB_TEST_NAME debe ser distinta de DB_NAME para no tocar la base de desarrollo',
    );
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('La evaluación no está permitida con NODE_ENV=production');
  }
  return { ...env, DB_NAME: testDbName, LOG_LEVEL: 'error' };
}

// Elimina las tablas de la base de pruebas y la recrea con las migraciones y los seeds.
export async function resetDatabase(dbConfig) {
  await withMigrationConnection(dbConfig, async (connection) => {
    await dropAllTables(connection, dbConfig.name);
    await migrate(connection);
    await seed(connection);
  });
}

// Borra clientes, conversaciones, pedidos y preguntas, y restablece el catálogo con los seeds.
export async function restoreSeedData(dbConfig) {
  await withMigrationConnection(dbConfig, async (connection) => {
    for (const table of CUSTOMER_DATA_TABLES) await connection.query(`DELETE FROM ${table}`);
    await seed(connection);
  });
}

async function scrollPayloads(client, collection, fields) {
  const payloads = [];
  let offset;
  do {
    let page;
    try {
      page = await client.scroll(collection, {
        limit: SCROLL_PAGE_SIZE,
        offset,
        with_payload: fields,
        with_vector: false,
      });
    } catch (err) {
      if (err?.status === 404) {
        throw new Error(`Falta la colección ${collection} en Qdrant; ejecuta npm run kb:index`, {
          cause: err,
        });
      }
      throw err;
    }
    payloads.push(...page.points.map((point) => point.payload ?? {}));
    offset = page.next_page_offset ?? undefined;
  } while (offset !== undefined);
  return payloads;
}

function compareIndexed({ label, expected, indexed }) {
  const problems = [];
  for (const [id, text] of expected) {
    if (!indexed.has(id)) problems.push(`${label} #${id} ("${text}") falta en Qdrant`);
    else if (indexed.get(id) !== text) {
      problems.push(`${label} #${id} es "${text}" en MySQL y "${indexed.get(id)}" en Qdrant`);
    }
  }
  for (const [id, text] of indexed) {
    if (!expected.has(id)) {
      problems.push(
        `${label} #${id} ("${text}") está en Qdrant, pero no entre los registros activos de MySQL`,
      );
    }
  }
  return problems;
}

/**
 * Compara, solo con lecturas, las colecciones de Qdrant con la base de pruebas: los productos
 * activos y las FAQ deben tener los mismos ids y textos. Devuelve la lista de diferencias.
 */
export async function verifyVectorCatalog({ client, collectionPrefix, products, faqs }) {
  const productPayloads = await scrollPayloads(client, `${collectionPrefix}${PRODUCT_COLLECTION}`, [
    'product_id',
    'name',
  ]);
  const faqPayloads = await scrollPayloads(client, `${collectionPrefix}${FAQ_COLLECTION}`, [
    'faq_id',
    'question',
  ]);

  return [
    ...compareIndexed({
      label: 'el producto',
      expected: new Map(products.filter((p) => p.isActive).map((p) => [p.id, p.name])),
      indexed: new Map(productPayloads.map((payload) => [payload.product_id, payload.name])),
    }),
    ...compareIndexed({
      label: 'la FAQ',
      expected: new Map(faqs.map((faq) => [faq.id, faq.question])),
      indexed: new Map(faqPayloads.map((payload) => [payload.faq_id, payload.question])),
    }),
  ];
}

export function stockBySku(products) {
  return Object.fromEntries(products.map((product) => [product.sku, product.stock]));
}

function toOrderEffect(order, skuById) {
  return {
    code: order.code,
    customerName: order.customerName,
    phone: order.phone,
    deliveryAddress: order.deliveryAddress,
    total: formatSoles(order.totalCents),
    items: order.items.map((item) => ({
      sku: skuById.get(item.productId) ?? `#${item.productId}`,
      name: item.productName,
      quantity: item.quantity,
      unitPrice: formatSoles(item.unitPriceCents),
      subtotal: formatSoles(item.subtotalCents),
    })),
  };
}

/**
 * Lee de MySQL los efectos de un escenario para su cliente:
 * { orders, stock, initialStock, pendingQuestions }.
 */
export function createEffectsReader({ repositories, initialStock }) {
  return async function readEffects({ channel, externalUserId }) {
    const products = await repositories.products.findAll({ onlyActive: false });
    const snapshot = {
      orders: [],
      stock: stockBySku(products),
      initialStock,
      pendingQuestions: [],
    };
    const customer = await repositories.customers.findByChannelAndExternalId(
      channel,
      externalUserId,
    );
    if (!customer) return snapshot;

    const skuById = new Map(products.map((product) => [product.id, product.sku]));
    const { orders } = await repositories.orders.list({
      customerId: customer.id,
      limit: MAX_PAGE_SIZE,
    });
    const { pendingQuestions } = await repositories.pendingQuestions.list({
      limit: MAX_PAGE_SIZE,
    });
    return {
      ...snapshot,
      orders: orders.map((order) => toOrderEffect(order, skuById)),
      pendingQuestions: pendingQuestions
        .filter((pending) => pending.customerId === customer.id)
        .map(({ question }) => ({ question })),
    };
  };
}
