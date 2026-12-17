import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createMysqlPendingQuestionRepository } from '../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';
import { createTestPool, uniqueExternalId } from '../helpers/database.js';

const pool = createTestPool();
const pendingQuestions = createMysqlPendingQuestionRepository(pool);
let customerId;
let conversationId;

beforeAll(async () => {
  const { customer } = await createMysqlCustomerRepository(pool).findOrCreate({
    channel: 'messenger',
    externalId: uniqueExternalId('psid'),
  });
  customerId = customer.id;
  conversationId = (await createMysqlConversationRepository(pool).create(customerId)).id;
});

afterAll(() => pool.end());

describe('createMysqlPendingQuestionRepository', () => {
  it('create registra la pregunta como abierta', async () => {
    const question = await pendingQuestions.create({
      customerId,
      conversationId,
      question: '¿Venden tubos de PVC de 4"?',
    });

    expect(question).toEqual({
      id: expect.any(Number),
      customerId,
      conversationId,
      question: '¿Venden tubos de PVC de 4"?',
      status: 'open',
      answer: null,
      createdAt: expect.any(Date),
      answeredAt: null,
    });
  });

  it('create admite preguntas sin conversación', async () => {
    const question = await pendingQuestions.create({ customerId, question: '¿Hacen factura?' });

    expect(question.conversationId).toBeNull();
  });

  it('findByStatus lista las preguntas del estado indicado en orden de creación', async () => {
    const first = await pendingQuestions.create({ customerId, question: 'Primera' });
    const second = await pendingQuestions.create({ customerId, question: 'Segunda' });

    const open = (await pendingQuestions.findByStatus('open')).filter(
      (question) => question.customerId === customerId,
    );
    const answered = await pendingQuestions.findByStatus('answered');

    expect(open.map((question) => question.id).slice(-2)).toEqual([first.id, second.id]);
    expect(open.every((question) => question.status === 'open')).toBe(true);
    expect(answered.some((question) => question.customerId === customerId)).toBe(false);
  });
});
