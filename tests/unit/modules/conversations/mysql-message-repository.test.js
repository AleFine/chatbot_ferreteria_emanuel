import { describe, expect, it } from 'vitest';
import {
  createMysqlMessageRepository,
  mapMessageRow,
} from '../../../../src/modules/conversations/infrastructure/mysql-message-repository.js';
import { createFakeExecutor } from '../../helpers/fake-executor.js';

describe('mapMessageRow', () => {
  it('convierte la fila en un mensaje en camelCase', () => {
    const createdAt = new Date('2026-01-10T15:00:00.000Z');

    expect(
      mapMessageRow({
        id: 3,
        conversation_id: 2,
        role: 'tool',
        content: null,
        tool_name: 'check_availability',
        tool_call_id: 'call_abc',
        payload: { available: true },
        external_id: null,
        created_at: createdAt,
      }),
    ).toEqual({
      id: 3,
      conversationId: 2,
      role: 'tool',
      content: null,
      toolName: 'check_availability',
      toolCallId: 'call_abc',
      payload: { available: true },
      externalId: null,
      createdAt,
    });
  });
});

describe('createMysqlMessageRepository', () => {
  it('append serializa el payload y completa con null los campos omitidos', async () => {
    const db = createFakeExecutor(() => ({ insertId: 10 }));

    const result = await createMysqlMessageRepository(db).append({
      conversationId: 2,
      role: 'tool',
      payload: { items: [1, 2] },
    });

    expect(result).toEqual({ id: 10, duplicate: false });
    expect(db.calls[0].params).toEqual([2, 'tool', null, null, null, '{"items":[1,2]}', null]);
  });

  it('append propaga la clave duplicada si el mensaje no tiene external_id', async () => {
    const db = createFakeExecutor(() => {
      throw Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' });
    });

    await expect(
      createMysqlMessageRepository(db).append({ conversationId: 2, role: 'user', content: 'Hola' }),
    ).rejects.toThrow('Duplicate entry');
  });

  it('findByConversationId excluye las filas de herramientas salvo que se pidan', async () => {
    const db = createFakeExecutor(() => []);
    const repository = createMysqlMessageRepository(db);

    await repository.findByConversationId(4);
    await repository.findByConversationId(4, { includeTools: true });

    expect(db.calls[0].sql).toMatch(
      /WHERE conversation_id = \? AND role <> 'tool' ORDER BY created_at, id$/,
    );
    expect(db.calls[1].sql).toMatch(/WHERE conversation_id = \? ORDER BY created_at, id$/);
    expect(db.calls.map((call) => call.params)).toEqual([[4], [4]]);
  });

  it.each([[0], [-1], [2.5], ['5']])(
    'findRecentByConversationId rechaza el límite %o',
    async (limit) => {
      const db = createFakeExecutor();

      await expect(
        createMysqlMessageRepository(db).findRecentByConversationId(1, limit),
      ).rejects.toThrow(RangeError);
      expect(db.calls).toHaveLength(0);
    },
  );
});
