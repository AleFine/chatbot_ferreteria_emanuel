import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyMigrations,
  applySeeds,
  checksumOf,
  dropAllTables,
  readSqlFiles,
} from '../../../../src/shared/db/migrator.js';
import { createFakeExecutor } from '../../helpers/fake-executor.js';

function migration(name, sql = `CREATE TABLE ${name.replace('.sql', '')} (id INT);`) {
  return { name, sql, checksum: checksumOf(sql) };
}

// Simula la tabla schema_migrations con las filas indicadas.
function fakeConnection(appliedRows = []) {
  return createFakeExecutor((sql) => {
    if (sql.startsWith('SELECT name, checksum FROM schema_migrations')) return appliedRows;
    return { affectedRows: 0 };
  });
}

const executedSql = (connection) => connection.calls.map((call) => call.sql);

describe('applyMigrations', () => {
  it('crea la tabla de control antes de leer las migraciones aplicadas', async () => {
    const connection = fakeConnection();

    await applyMigrations(connection, []);

    expect(connection.calls[0].sql).toMatch(/^CREATE TABLE IF NOT EXISTS schema_migrations/);
    expect(connection.calls[1].sql).toMatch(/^SELECT name, checksum FROM schema_migrations/);
  });

  it('aplica las pendientes ordenadas por nombre y registra cada una con su checksum', async () => {
    const connection = fakeConnection();
    const second = migration('0002_b.sql');
    const first = migration('0001_a.sql');
    const third = migration('0010_c.sql');

    const applied = await applyMigrations(connection, [third, first, second]);

    expect(applied).toEqual(['0001_a.sql', '0002_b.sql', '0010_c.sql']);
    expect(connection.calls.slice(2)).toEqual([
      { sql: first.sql, params: undefined },
      {
        sql: expect.stringMatching(/^INSERT INTO schema_migrations/),
        params: [first.name, first.checksum],
      },
      { sql: second.sql, params: undefined },
      {
        sql: expect.stringMatching(/^INSERT INTO schema_migrations/),
        params: [second.name, second.checksum],
      },
      { sql: third.sql, params: undefined },
      {
        sql: expect.stringMatching(/^INSERT INTO schema_migrations/),
        params: [third.name, third.checksum],
      },
    ]);
  });

  it('omite las migraciones ya aplicadas con el mismo checksum', async () => {
    const first = migration('0001_a.sql');
    const second = migration('0002_b.sql');
    const connection = fakeConnection([{ name: first.name, checksum: first.checksum }]);

    const applied = await applyMigrations(connection, [first, second]);

    expect(applied).toEqual(['0002_b.sql']);
    expect(executedSql(connection)).not.toContain(first.sql);
    expect(executedSql(connection)).toContain(second.sql);
  });

  it('no hace nada cuando todas las migraciones están aplicadas', async () => {
    const first = migration('0001_a.sql');
    const connection = fakeConnection([{ name: first.name, checksum: first.checksum }]);

    const applied = await applyMigrations(connection, [first]);

    expect(applied).toEqual([]);
    expect(connection.calls).toHaveLength(2);
  });

  it('falla sin aplicar nada si cambió una migración ya aplicada', async () => {
    const edited = migration('0001_a.sql', 'CREATE TABLE a (id BIGINT);');
    const pending = migration('0002_b.sql');
    const connection = fakeConnection([{ name: edited.name, checksum: checksumOf('original') }]);

    await expect(applyMigrations(connection, [edited, pending])).rejects.toThrow(
      /0001_a\.sql cambió después de aplicarse/,
    );
    expect(connection.calls).toHaveLength(2);
  });

  it('identifica la migración que falla y no la registra', async () => {
    const broken = migration('0001_a.sql', 'CREATE TABL a;');
    const connection = createFakeExecutor((sql) => {
      if (sql === broken.sql) throw new Error('You have an error in your SQL syntax');
      return [];
    });

    const error = await applyMigrations(connection, [broken]).catch((err) => err);

    expect(error.message).toMatch(/Falló la migración 0001_a\.sql: You have an error/);
    expect(error.cause).toBeInstanceOf(Error);
    expect(executedSql(connection).some((sql) => sql.startsWith('INSERT'))).toBe(false);
  });
});

describe('applySeeds', () => {
  it('ejecuta los seeds ordenados por nombre', async () => {
    const connection = createFakeExecutor();
    const products = { name: '0001_products.sql', sql: 'INSERT INTO products VALUES (1);' };
    const faqs = { name: '0002_faqs.sql', sql: 'INSERT INTO faqs VALUES (1);' };

    const executed = await applySeeds(connection, [faqs, products]);

    expect(executed).toEqual(['0001_products.sql', '0002_faqs.sql']);
    expect(executedSql(connection)).toEqual([products.sql, faqs.sql]);
  });
});

describe('dropAllTables', () => {
  it('no ejecuta DROP cuando el esquema está vacío', async () => {
    const connection = createFakeExecutor(() => []);

    const dropped = await dropAllTables(connection, 'ferreteria_test');

    expect(dropped).toEqual([]);
    expect(connection.calls).toHaveLength(1);
    expect(connection.calls[0].params).toEqual(['ferreteria_test']);
  });

  it('elimina las tablas del esquema con las llaves foráneas desactivadas y las reactiva', async () => {
    const connection = createFakeExecutor((sql) =>
      sql.startsWith('SELECT') ? [{ name: 'products' }, { name: 'order`items' }] : [],
    );

    const dropped = await dropAllTables(connection, 'ferreteria_test');

    expect(dropped).toEqual(['products', 'order`items']);
    expect(executedSql(connection).slice(1)).toEqual([
      'SET FOREIGN_KEY_CHECKS = 0',
      'DROP TABLE IF EXISTS `ferreteria_test`.`products`, `ferreteria_test`.`order``items`',
      'SET FOREIGN_KEY_CHECKS = 1',
    ]);
  });

  it('reactiva las llaves foráneas aunque falle el DROP', async () => {
    const connection = createFakeExecutor((sql) => {
      if (sql.startsWith('SELECT')) return [{ name: 'products' }];
      if (sql.startsWith('DROP')) throw new Error('lock wait timeout');
      return [];
    });

    await expect(dropAllTables(connection, 'ferreteria_test')).rejects.toThrow('lock wait timeout');
    expect(executedSql(connection).at(-1)).toBe('SET FOREIGN_KEY_CHECKS = 1');
  });
});

describe('readSqlFiles', () => {
  let dir;

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('lee solo archivos .sql con su contenido y checksum sha256', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'migrator-'));
    await writeFile(path.join(dir, '0001_a.sql'), 'SELECT 1;');
    await writeFile(path.join(dir, 'notas.txt'), 'ignorar');

    const files = await readSqlFiles(dir);

    expect(files).toEqual([
      {
        name: '0001_a.sql',
        sql: 'SELECT 1;',
        checksum: checksumOf('SELECT 1;'),
      },
    ]);
    expect(files[0].checksum).toMatch(/^[0-9a-f]{64}$/);
  });
});
