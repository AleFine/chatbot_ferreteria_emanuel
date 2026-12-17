import { describe, expect, it } from 'vitest';
import {
  buildAgentMessages,
  TOOL_NOTES_HEADER,
  toModelMessages,
} from '../../../../src/modules/assistant/application/conversation-context.js';
import { createAssistantToolRegistry } from '../../../../src/modules/assistant/tools/index.js';

const registry = createAssistantToolRegistry({
  searchKnowledgeBase: async () => [],
  searchProducts: async () => [],
  pendingQuestionRepository: {},
});

let id = 0;
function stored(role, fields = {}) {
  id += 1;
  return {
    id,
    role,
    content: null,
    toolName: null,
    toolCallId: null,
    payload: null,
    ...fields,
  };
}

describe('toModelMessages', () => {
  it('envía los turnos como texto y resume las herramientas en una nota de fase commentary', () => {
    const history = [
      stored('user', { content: '¿Tienen taladros?' }),
      stored('tool', {
        toolName: 'search_products',
        toolCallId: 'call_1',
        payload: {
          arguments: { query: 'taladro' },
          result: {
            found: true,
            products: [
              { id: 6, name: 'Taladro Percutor', unit: 'unidad', price: 'S/ 189.00', stock: 3 },
            ],
          },
          durationMs: 120,
        },
      }),
      stored('tool', {
        toolName: 'search_knowledge_base',
        toolCallId: 'call_2',
        payload: {
          arguments: { query: '¿Hacen delivery?' },
          error: { code: 'TOOL_FAILED', message: 'x' },
          durationMs: 5,
        },
      }),
      stored('assistant', { content: 'Sí, el taladro cuesta S/ 189.00.' }),
    ];

    expect(toModelMessages(history, registry)).toEqual([
      { role: 'user', content: '¿Tienen taladros?' },
      {
        role: 'assistant',
        phase: 'commentary',
        content: [
          TOOL_NOTES_HEADER,
          '- search_products: "taladro" → #6 Taladro Percutor, S/ 189.00 por unidad, stock 3',
          '- search_knowledge_base({"query":"¿Hacen delivery?"}) → error TOOL_FAILED',
        ].join('\n'),
      },
      { role: 'assistant', phase: 'final_answer', content: 'Sí, el taladro cuesta S/ 189.00.' },
    ]);
  });

  it('no reenvía items de llamadas ni de razonamiento de turnos anteriores', () => {
    const messages = toModelMessages(
      [
        stored('user', { content: 'Hola' }),
        stored('tool', {
          toolName: 'search_products',
          payload: { arguments: { query: 'x' }, result: { found: false, products: [] } },
        }),
        stored('assistant', { content: 'Respuesta' }),
      ],
      registry,
    );

    for (const message of messages) {
      expect(message).not.toHaveProperty('type');
      expect(['user', 'assistant']).toContain(message.role);
    }
  });

  it('omite los mensajes sin texto', () => {
    expect(toModelMessages([stored('assistant', { content: null })], registry)).toEqual([]);
  });
});

describe('buildAgentMessages', () => {
  it('coloca el contexto de sesión después del historial y termina con el mensaje actual', () => {
    const messages = buildAgentMessages({
      history: [stored('user', { content: 'Hola' }), stored('assistant', { content: '¡Hola!' })],
      toolRegistry: registry,
      sessionContext: '# Contexto de la sesión',
      userText: '¿Abren mañana?',
    });

    expect(messages).toEqual([
      { role: 'user', content: 'Hola' },
      { role: 'assistant', phase: 'final_answer', content: '¡Hola!' },
      { role: 'developer', content: '# Contexto de la sesión' },
      { role: 'user', content: '¿Abren mañana?' },
    ]);
  });
});
