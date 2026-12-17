import { describe, expect, it } from 'vitest';
import { createMysqlPendingQuestionRepository } from '../../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';
import { createFakeExecutor } from '../../helpers/fake-executor.js';

const createdAt = new Date('2026-12-17T15:00:00.000Z');

const questionRow = {
  id: 4,
  customer_id: 7,
  conversation_id: 70,
  question: '¿Venden tubos de PVC de 4"?',
  status: 'open',
  answer: null,
  created_at: createdAt,
  answered_at: null,
};

function pagedExecutor(total) {
  return createFakeExecutor((sql) =>
    sql.startsWith('SELECT COUNT(*)') ? [{ total }] : [questionRow],
  );
}

describe('createMysqlPendingQuestionRepository.list', () => {
  it('filtra por estado, pagina de la más antigua a la más reciente y devuelve el total', async () => {
    const db = pagedExecutor(21);

    const page = await createMysqlPendingQuestionRepository(db).list({
      status: 'open',
      limit: 10,
      offset: 20,
    });

    expect(page).toEqual({
      pendingQuestions: [
        {
          id: 4,
          customerId: 7,
          conversationId: 70,
          question: '¿Venden tubos de PVC de 4"?',
          status: 'open',
          answer: null,
          createdAt,
          answeredAt: null,
        },
      ],
      total: 21,
    });
    expect(db.calls[0].sql).toMatch(/WHERE status = \?$/);
    expect(db.calls[0].params).toEqual(['open']);
    expect(db.calls[1].sql).toMatch(/ORDER BY created_at, id LIMIT \? OFFSET \?$/);
    expect(db.calls[1].params).toEqual(['open', 10, 20]);
  });

  it('sin estado lista todas con la página por defecto', async () => {
    const db = pagedExecutor(1);

    await createMysqlPendingQuestionRepository(db).list();

    expect(db.calls[0].sql).toMatch(/WHERE 1 = 1$/);
    expect(db.calls[1].params).toEqual([20, 0]);
  });

  it.each([[{ limit: 0 }], [{ limit: 101 }], [{ offset: -1 }], [{ status: 'closed' }]])(
    'rechaza parámetros inválidos %o',
    async (options) => {
      const db = pagedExecutor(0);

      await expect(createMysqlPendingQuestionRepository(db).list(options)).rejects.toThrow(
        RangeError,
      );
      expect(db.calls).toHaveLength(0);
    },
  );
});
