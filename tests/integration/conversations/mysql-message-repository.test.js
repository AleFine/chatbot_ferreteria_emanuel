import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMysqlConversationRepository } from '../../../src/modules/conversations/infrastructure/mysql-conversation-repository.js';
import { createMysqlMessageRepository } from '../../../src/modules/conversations/infrastructure/mysql-message-repository.js';
import { createMysqlCustomerRepository } from '../../../src/modules/customers/infrastructure/mysql-customer-repository.js';
import { countRows, createTestPool, uniqueExternalId } from '../helpers/database.js';

const pool = createTestPool();
const messages = createMysqlMessageRepository(pool);

async function createConversation() {
  const { customer } = await createMysqlCustomerRepository(pool).findOrCreate({
    channel: 'messenger',
    externalId: uniqueExternalId('psid'),
  });
  return createMysqlConversationRepository(pool).create(customer.id);
}

let conversationId;

beforeAll(async () => {
  conversationId = (await createConversation()).id;
});

afterAll(() => pool.end());

describe('createMysqlMessageRepository', () => {
  it('append descarta un mensaje cuyo external_id ya existe', async () => {
    const externalId = uniqueExternalId('m');

    const first = await messages.append({
      conversationId,
      role: 'user',
      content: 'Hola',
      externalId,
    });
    const retry = await messages.append({
      conversationId,
      role: 'user',
      content: 'Hola',
      externalId,
    });

    expect(first).toEqual({ id: expect.any(Number), duplicate: false });
    expect(retry).toEqual({ id: null, duplicate: true });
    expect(await countRows(pool, 'messages', 'external_id = ?', [externalId])).toBe(1);
  });

  it('existsByExternalId indica si el identificador ya fue registrado', async () => {
    const externalId = uniqueExternalId('m');

    expect(await messages.existsByExternalId(externalId)).toBe(false);
    await messages.append({ conversationId, role: 'user', content: 'Hola', externalId });
    expect(await messages.existsByExternalId(externalId)).toBe(true);
    expect(await messages.existsByExternalId(externalId.toUpperCase())).toBe(false);
  });

  it('permite varios mensajes sin external_id', async () => {
    const first = await messages.append({ conversationId, role: 'assistant', content: 'Uno' });
    const second = await messages.append({ conversationId, role: 'assistant', content: 'Dos' });

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(false);
    expect(second.id).toBeGreaterThan(first.id);
  });

  it('findRecentByConversationId devuelve los últimos N en orden cronológico', async () => {
    const { id } = await createConversation();
    for (const content of ['m1', 'm2', 'm3', 'm4', 'm5']) {
      await messages.append({ conversationId: id, role: 'user', content });
    }

    const recent = await messages.findRecentByConversationId(id, 3);
    const all = await messages.findRecentByConversationId(id, 50);

    expect(recent.map((message) => message.content)).toEqual(['m3', 'm4', 'm5']);
    expect(all.map((message) => message.content)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });

  it('conserva los datos de herramientas y devuelve el payload como objeto', async () => {
    const { id } = await createConversation();
    const payload = { sku: 'LLA-STILLSON-14', available: true, detalle: 'Llave Stillson 14"' };

    await messages.append({
      conversationId: id,
      role: 'tool',
      toolName: 'check_availability',
      toolCallId: 'call_AbC123',
      payload,
    });
    const [message] = await messages.findRecentByConversationId(id, 1);

    expect(message).toEqual({
      id: expect.any(Number),
      conversationId: id,
      role: 'tool',
      content: null,
      toolName: 'check_availability',
      toolCallId: 'call_AbC123',
      payload,
      externalId: null,
      createdAt: expect.any(Date),
    });
  });
});
