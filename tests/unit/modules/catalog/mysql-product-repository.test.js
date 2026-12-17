import { describe, expect, it } from 'vitest';
import {
  createMysqlProductRepository,
  mapProductRow,
} from '../../../../src/modules/catalog/infrastructure/mysql-product-repository.js';
import { createFakeExecutor } from '../../helpers/fake-executor.js';

const row = {
  id: 1,
  sku: 'CEM-PORTLAND-I-42KG',
  name: 'Cemento Portland Tipo I (Bolsa 42.5 kg)',
  description: 'Cemento de alta resistencia ideal para estructuras, muros y pisos.',
  search_terms: 'cemento, bolsa de cemento',
  unit: 'bolsa',
  price: '28.50',
  stock: 10,
  is_active: 1,
};

describe('mapProductRow', () => {
  it('convierte la fila en un producto con precio en céntimos', () => {
    expect(mapProductRow(row)).toEqual({
      id: 1,
      sku: 'CEM-PORTLAND-I-42KG',
      name: 'Cemento Portland Tipo I (Bolsa 42.5 kg)',
      description: 'Cemento de alta resistencia ideal para estructuras, muros y pisos.',
      searchTerms: 'cemento, bolsa de cemento',
      unit: 'bolsa',
      priceCents: 2850,
      stock: 10,
      isActive: true,
    });
  });

  it('interpreta is_active = 0 como inactivo', () => {
    expect(mapProductRow({ ...row, is_active: 0 }).isActive).toBe(false);
  });
});

describe('createMysqlProductRepository', () => {
  it('findByIds no consulta la base de datos con una lista vacía', async () => {
    const db = createFakeExecutor();

    await expect(createMysqlProductRepository(db).findByIds([])).resolves.toEqual([]);
    expect(db.calls).toHaveLength(0);
  });

  it('findByIds usa un marcador por cada id distinto', async () => {
    const db = createFakeExecutor(() => [row]);

    await createMysqlProductRepository(db).findByIds([1, 3, 1]);

    expect(db.calls[0].sql).toMatch(/WHERE id IN \(\?, \?\)/);
    expect(db.calls[0].params).toEqual([1, 3]);
  });

  it('findByIdsForUpdate bloquea las filas en orden ascendente de id', async () => {
    const db = createFakeExecutor(() => [row]);

    await createMysqlProductRepository(db).findByIdsForUpdate([5, 1, 5]);

    expect(db.calls[0].sql).toMatch(/WHERE id IN \(\?, \?\) ORDER BY id FOR UPDATE$/);
    expect(db.calls[0].params).toEqual([1, 5]);
  });

  it('decrementStock descuenta solo si el stock alcanza', async () => {
    const db = createFakeExecutor((sql, params) => ({ affectedRows: params[0] <= 3 ? 1 : 0 }));
    const repository = createMysqlProductRepository(db);

    await expect(repository.decrementStock(7, 3)).resolves.toBe(true);
    await expect(repository.decrementStock(7, 4)).resolves.toBe(false);
    expect(db.calls[0]).toEqual({
      sql: 'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?',
      params: [3, 7, 3],
    });
  });

  it('findAll filtra por productos activos salvo que se indique lo contrario', async () => {
    const db = createFakeExecutor(() => []);
    const repository = createMysqlProductRepository(db);

    await repository.findAll();
    await repository.findAll({ onlyActive: false });

    expect(db.calls[0].sql).toMatch(/WHERE is_active = TRUE/);
    expect(db.calls[1].sql).not.toMatch(/WHERE/);
  });
});
