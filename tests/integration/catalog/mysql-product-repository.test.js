import { afterAll, describe, expect, it } from 'vitest';
import { createMysqlProductRepository } from '../../../src/modules/catalog/infrastructure/mysql-product-repository.js';
import { createTestPool } from '../helpers/database.js';

const pool = createTestPool();
const products = createMysqlProductRepository(pool);

afterAll(() => pool.end());

async function findBySku(sku) {
  return (await products.findAll({ onlyActive: false })).find((product) => product.sku === sku);
}

describe('createMysqlProductRepository', () => {
  it('findAll devuelve los productos activos con el formato de dominio', async () => {
    const all = await products.findAll();

    expect(all).toHaveLength(10);
    expect(all[0]).toEqual({
      id: expect.any(Number),
      sku: 'CEM-PORTLAND-I-42KG',
      name: 'Cemento Portland Tipo I (Bolsa 42.5 kg)',
      description: 'Cemento de alta resistencia ideal para estructuras, muros y pisos.',
      searchTerms: expect.stringContaining('bolsa de cemento'),
      unit: 'bolsa',
      priceCents: 2850,
      stock: 10,
      isActive: true,
    });
  });

  it('findAll excluye los inactivos salvo con onlyActive=false, dentro de una transacción', async () => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const transactional = createMysqlProductRepository(connection);
      await connection.execute('UPDATE products SET is_active = FALSE WHERE sku = ?', [
        'LLA-STILLSON-14',
      ]);

      const active = await transactional.findAll();
      const all = await transactional.findAll({ onlyActive: false });

      expect(active.map((product) => product.sku)).not.toContain('LLA-STILLSON-14');
      expect(all.find((product) => product.sku === 'LLA-STILLSON-14').isActive).toBe(false);
    } finally {
      await connection.rollback();
      connection.release();
    }

    expect((await findBySku('LLA-STILLSON-14')).isActive).toBe(true);
  });

  it('todos los productos del seed tienen términos de búsqueda', async () => {
    const all = await products.findAll({ onlyActive: false });

    expect(all.every((product) => product.searchTerms.length > 0)).toBe(true);
  });

  it('findById devuelve el producto o null si no existe', async () => {
    const stillson = await findBySku('LLA-STILLSON-14');

    expect(await products.findById(stillson.id)).toEqual(stillson);
    expect(stillson).toMatchObject({ priceCents: 4600, stock: 1, unit: 'unidad' });
    expect(await products.findById(999_999)).toBeNull();
  });

  it('findByIds devuelve los existentes sin duplicados y ordenados por id', async () => {
    const all = await products.findAll();
    const [first, second] = all;

    const found = await products.findByIds([second.id, 999_999, first.id, second.id]);

    expect(found).toEqual([first, second]);
  });
});
