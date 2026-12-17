import { describe, expect, it } from 'vitest';
import {
  createMysqlCustomerRepository,
  mapCustomerRow,
} from '../../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createFakeExecutor } from '../../helpers/fake-executor.js';

const row = {
  id: 7,
  channel: 'messenger',
  external_id: '2483726491',
  full_name: 'Ana Quispe',
  phone: '987654321',
  address: null,
};

function duplicateKeyError() {
  return Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
}

describe('mapCustomerRow', () => {
  it('convierte la fila en un cliente en camelCase', () => {
    expect(mapCustomerRow(row)).toEqual({
      id: 7,
      channel: 'messenger',
      externalId: '2483726491',
      fullName: 'Ana Quispe',
      phone: '987654321',
      address: null,
    });
  });
});

describe('createMysqlCustomerRepository', () => {
  it('findOrCreate devuelve created=false si otra inserción concurrente ganó', async () => {
    let selects = 0;
    const db = createFakeExecutor((sql) => {
      if (sql.startsWith('INSERT')) throw duplicateKeyError();
      selects += 1;
      return selects === 1 ? [] : [row];
    });

    const result = await createMysqlCustomerRepository(db).findOrCreate({
      channel: 'messenger',
      externalId: '2483726491',
    });

    expect(result).toEqual({ customer: mapCustomerRow(row), created: false });
    expect(db.calls.at(-1).sql).toMatch(/FOR SHARE$/);
  });

  it('findOrCreate propaga errores distintos a clave duplicada', async () => {
    const db = createFakeExecutor((sql) => {
      if (sql.startsWith('INSERT')) throw new Error('conexión perdida');
      return [];
    });

    await expect(
      createMysqlCustomerRepository(db).findOrCreate({ channel: 'api', externalId: 'x' }),
    ).rejects.toThrow('conexión perdida');
  });

  it('updateProfile actualiza solo los campos presentes', async () => {
    const db = createFakeExecutor((sql) => (sql.startsWith('SELECT') ? [row] : {}));

    await createMysqlCustomerRepository(db).updateProfile(7, { phone: '987654321', address: null });

    expect(db.calls[0]).toEqual({
      sql: 'UPDATE customers SET phone = ?, address = ? WHERE id = ?',
      params: ['987654321', null, 7],
    });
  });

  it('updateProfile sin campos no ejecuta UPDATE', async () => {
    const db = createFakeExecutor(() => [row]);

    await createMysqlCustomerRepository(db).updateProfile(7, {});

    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toMatch(/^SELECT/);
  });
});
