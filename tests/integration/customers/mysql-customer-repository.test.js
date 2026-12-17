import { afterAll, describe, expect, it } from 'vitest';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from '../../../src/modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createMysqlPendingQuestionRepository } from '../../../src/modules/support/infrastructure/mysql-pending-question-repository.js';
import { countRows, createTestPool, uniqueExternalId } from '../helpers/database.js';

const pool = createTestPool();
const customers = createMysqlCustomerRepository(pool);

afterAll(() => pool.end());

describe('createMysqlCustomerRepository', () => {
  it('findOrCreate crea el cliente la primera vez y luego lo reutiliza', async () => {
    const externalId = uniqueExternalId('psid');

    const first = await customers.findOrCreate({ channel: 'messenger', externalId });
    const second = await customers.findOrCreate({ channel: 'messenger', externalId });

    expect(first).toEqual({
      created: true,
      customer: {
        id: expect.any(Number),
        channel: 'messenger',
        externalId,
        fullName: null,
        phone: null,
        address: null,
      },
    });
    expect(second).toEqual({ created: false, customer: first.customer });
  });

  it('findOrCreate en paralelo crea una sola fila y solo una llamada informa created=true', async () => {
    const externalId = uniqueExternalId('psid');

    const results = await Promise.all(
      Array.from({ length: 8 }, () => customers.findOrCreate({ channel: 'messenger', externalId })),
    );

    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(new Set(results.map((result) => result.customer.id)).size).toBe(1);
    expect(
      await countRows(pool, 'customers', 'channel = ? AND external_id = ?', [
        'messenger',
        externalId,
      ]),
    ).toBe(1);
  });

  it('distingue el canal y las mayúsculas del identificador externo', async () => {
    const externalId = uniqueExternalId('AbC');

    const messenger = await customers.findOrCreate({ channel: 'messenger', externalId });
    const api = await customers.findOrCreate({ channel: 'api', externalId });
    const lowercase = await customers.findOrCreate({
      channel: 'messenger',
      externalId: externalId.toLowerCase(),
    });

    expect(api.created).toBe(true);
    expect(lowercase.created).toBe(true);
    expect(new Set([messenger, api, lowercase].map((result) => result.customer.id)).size).toBe(3);
    expect(await customers.findByChannelAndExternalId('api', 'no-existe')).toBeNull();
  });

  it('updateProfile actualiza solo los campos indicados', async () => {
    const { customer } = await customers.findOrCreate({
      channel: 'api',
      externalId: uniqueExternalId(),
    });

    await customers.updateProfile(customer.id, { fullName: 'Ana Quispe', phone: '987654321' });
    const updated = await customers.updateProfile(customer.id, { address: 'Av. Los Olivos 123' });

    expect(updated).toEqual({
      ...customer,
      fullName: 'Ana Quispe',
      phone: '987654321',
      address: 'Av. Los Olivos 123',
    });
  });

  it('al eliminar un cliente se eliminan sus conversaciones, mensajes y preguntas pendientes', async () => {
    const { customer } = await customers.findOrCreate({
      channel: 'messenger',
      externalId: uniqueExternalId('psid'),
    });
    const conversation = await createMysqlConversationRepository(pool).create(customer.id);
    await createMysqlMessageRepository(pool).append({
      conversationId: conversation.id,
      role: 'user',
      content: 'Hola',
    });
    await createMysqlPendingQuestionRepository(pool).create({
      customerId: customer.id,
      conversationId: conversation.id,
      question: '¿Venden tubos de PVC?',
    });

    await pool.execute('DELETE FROM customers WHERE id = ?', [customer.id]);

    expect(await countRows(pool, 'conversations', 'customer_id = ?', [customer.id])).toBe(0);
    expect(await countRows(pool, 'messages', 'conversation_id = ?', [conversation.id])).toBe(0);
    expect(await countRows(pool, 'pending_questions', 'customer_id = ?', [customer.id])).toBe(0);
  });
});
