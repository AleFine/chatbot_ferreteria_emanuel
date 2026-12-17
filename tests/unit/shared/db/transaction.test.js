import { describe, expect, it, vi } from 'vitest';
import { withTransaction } from '../../../../src/shared/db/transaction.js';

function fakePool({ rollbackError } = {}) {
  const connection = {
    beginTransaction: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {
      if (rollbackError) throw rollbackError;
    }),
    release: vi.fn(),
    destroy: vi.fn(),
  };
  return { connection, getConnection: vi.fn(async () => connection) };
}

describe('withTransaction', () => {
  it('confirma la transacción, devuelve el resultado y libera la conexión', async () => {
    const pool = fakePool();

    const result = await withTransaction(pool, async (connection) => {
      expect(connection).toBe(pool.connection);
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(pool.connection.beginTransaction).toHaveBeenCalledOnce();
    expect(pool.connection.commit).toHaveBeenCalledOnce();
    expect(pool.connection.rollback).not.toHaveBeenCalled();
    expect(pool.connection.release).toHaveBeenCalledOnce();
  });

  it('revierte, libera la conexión y propaga el error del trabajo', async () => {
    const pool = fakePool();
    const failure = new Error('stock insuficiente');

    await expect(
      withTransaction(pool, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(pool.connection.commit).not.toHaveBeenCalled();
    expect(pool.connection.rollback).toHaveBeenCalledOnce();
    expect(pool.connection.release).toHaveBeenCalledOnce();
    expect(pool.connection.destroy).not.toHaveBeenCalled();
  });

  it('descarta la conexión si el rollback falla y conserva el error original', async () => {
    const pool = fakePool({ rollbackError: new Error('conexión perdida') });
    const failure = new Error('fallo del trabajo');

    await expect(
      withTransaction(pool, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(pool.connection.destroy).toHaveBeenCalledOnce();
  });

  it('revierte cuando falla el commit', async () => {
    const pool = fakePool();
    pool.connection.commit.mockRejectedValueOnce(new Error('deadlock'));

    await expect(withTransaction(pool, async () => 'ok')).rejects.toThrow('deadlock');

    expect(pool.connection.rollback).toHaveBeenCalledOnce();
    expect(pool.connection.release).toHaveBeenCalledOnce();
  });
});
