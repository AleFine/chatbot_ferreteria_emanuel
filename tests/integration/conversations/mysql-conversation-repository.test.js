import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { createTestPool, uniqueExternalId } from '../helpers/database.js';

const pool = createTestPool();
const conversations = createMysqlConversationRepository(pool);
let customerId;

beforeAll(async () => {
  const { customer } = await createMysqlCustomerRepository(pool).findOrCreate({
    channel: 'api',
    externalId: uniqueExternalId(),
  });
  customerId = customer.id;
});

afterAll(() => pool.end());

describe('createMysqlConversationRepository', () => {
  it('create devuelve una conversación activa con sus marcas de tiempo', async () => {
    const conversation = await conversations.create(customerId);

    expect(conversation).toEqual({
      id: expect.any(Number),
      customerId,
      status: 'active',
      startedAt: expect.any(Date),
      lastMessageAt: expect.any(Date),
    });
    expect(Math.abs(conversation.startedAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('findActiveByCustomerId devuelve la activa más reciente y null cuando no hay', async () => {
    const older = await conversations.create(customerId);
    const newer = await conversations.create(customerId);
    await conversations.touch(older.id, new Date('2020-01-01T00:00:00.000Z'));
    await conversations.touch(newer.id, new Date('2030-01-01T00:00:00.000Z'));

    expect((await conversations.findActiveByCustomerId(customerId)).id).toBe(newer.id);

    await conversations.close(newer.id);
    expect((await conversations.findActiveByCustomerId(customerId)).id).not.toBe(newer.id);

    const { customer } = await createMysqlCustomerRepository(pool).findOrCreate({
      channel: 'api',
      externalId: uniqueExternalId(),
    });
    expect(await conversations.findActiveByCustomerId(customer.id)).toBeNull();
  });

  it('touch guarda la fecha con precisión de milisegundos', async () => {
    const conversation = await conversations.create(customerId);
    const at = new Date('2031-05-04T10:20:30.456Z');

    await conversations.touch(conversation.id, at);

    expect((await conversations.findActiveByCustomerId(customerId)).lastMessageAt).toEqual(at);
  });
});
