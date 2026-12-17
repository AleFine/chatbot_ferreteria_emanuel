import { afterAll, describe, expect, it } from 'vitest';
import { createMysqlFaqRepository } from '../../../src/modules/knowledge/infrastructure/mysql-faq-repository.js';
import { createTestPool } from '../helpers/database.js';

const pool = createTestPool();
const faqs = createMysqlFaqRepository(pool);

afterAll(() => pool.end());

describe('createMysqlFaqRepository', () => {
  it('findAll devuelve las FAQ con su categoría, pregunta y respuesta', async () => {
    const all = await faqs.findAll();
    const countByCategory = Object.groupBy(all, (faq) => faq.category);

    expect(all).toHaveLength(11);
    expect(countByCategory.products).toHaveLength(5);
    expect(countByCategory.services).toHaveLength(3);
    expect(countByCategory.hours).toHaveLength(3);
    expect(all).toContainEqual({
      id: expect.any(Number),
      category: 'hours',
      question: '¿Atienden los domingos o feriados?',
      answer: 'No atendemos domingos ni feriados.',
    });
  });
});
