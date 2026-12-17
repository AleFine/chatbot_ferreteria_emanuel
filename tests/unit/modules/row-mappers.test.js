import { describe, expect, it } from 'vitest';
import { mapConversationRow } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { mapFaqRow } from '../../../src/modules/knowledge/infrastructure/mysql-faq-repository.js';
import { mapPendingQuestionRow } from '../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';

describe('mapFaqRow', () => {
  it('conserva solo los campos de la FAQ', () => {
    expect(
      mapFaqRow({
        id: 1,
        category: 'hours',
        question: '¿Cuál es el horario de atención?',
        answer: 'Atendemos de lunes a sábado entre 8:00 a.m. y 6:00 p.m.',
        created_at: new Date(),
      }),
    ).toEqual({
      id: 1,
      category: 'hours',
      question: '¿Cuál es el horario de atención?',
      answer: 'Atendemos de lunes a sábado entre 8:00 a.m. y 6:00 p.m.',
    });
  });
});

describe('mapConversationRow', () => {
  it('convierte la fila en una conversación en camelCase', () => {
    const startedAt = new Date('2026-01-10T15:00:00.000Z');
    const lastMessageAt = new Date('2026-01-10T15:05:00.000Z');

    expect(
      mapConversationRow({
        id: 4,
        customer_id: 7,
        status: 'active',
        started_at: startedAt,
        last_message_at: lastMessageAt,
      }),
    ).toEqual({ id: 4, customerId: 7, status: 'active', startedAt, lastMessageAt });
  });
});

describe('mapPendingQuestionRow', () => {
  it('convierte la fila en una pregunta pendiente en camelCase', () => {
    const createdAt = new Date('2026-01-10T15:00:00.000Z');

    expect(
      mapPendingQuestionRow({
        id: 9,
        customer_id: 7,
        conversation_id: null,
        question: '¿Venden tubos de PVC?',
        status: 'open',
        answer: null,
        created_at: createdAt,
        answered_at: null,
      }),
    ).toEqual({
      id: 9,
      customerId: 7,
      conversationId: null,
      question: '¿Venden tubos de PVC?',
      status: 'open',
      answer: null,
      createdAt,
      answeredAt: null,
    });
  });
});
