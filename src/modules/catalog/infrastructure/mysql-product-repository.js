import { decimalToCents } from '../../../shared/money.js';

const PRODUCT_COLUMNS = 'id, sku, name, description, search_terms, unit, price, stock, is_active';

export function mapProductRow(row) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    description: row.description,
    searchTerms: row.search_terms,
    unit: row.unit,
    priceCents: decimalToCents(row.price),
    stock: row.stock,
    isActive: Boolean(row.is_active),
  };
}

// db puede ser el pool o una conexión con una transacción abierta.
export function createMysqlProductRepository(db) {
  async function findAll({ onlyActive = true } = {}) {
    const where = onlyActive ? 'WHERE is_active = TRUE' : '';
    const [rows] = await db.execute(`SELECT ${PRODUCT_COLUMNS} FROM products ${where} ORDER BY id`);
    return rows.map(mapProductRow);
  }

  async function findById(id) {
    const [rows] = await db.execute(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = ?`, [id]);
    return rows.length > 0 ? mapProductRow(rows[0]) : null;
  }

  async function findByIds(ids) {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return [];

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const [rows] = await db.execute(
      `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id IN (${placeholders}) ORDER BY id`,
      uniqueIds,
    );
    return rows.map(mapProductRow);
  }

  return { findAll, findById, findByIds };
}
