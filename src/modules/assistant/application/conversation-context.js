export const TOOL_NOTES_HEADER =
  'Notas internas de las consultas que hice en ese turno (el cliente no las vio; precio y stock pueden haber cambiado):';

/**
 * Convierte los mensajes guardados en mensajes para el modelo.
 * Las respuestas previas van como assistant con fase final_answer. Las llamadas a herramientas de
 * turnos anteriores no se reenvían como items: se resumen en un mensaje assistant de fase commentary
 * que conserva datos como los ids de producto.
 */
export function toModelMessages(storedMessages, toolRegistry) {
  const result = [];
  let notes = [];

  function flushNotes() {
    if (notes.length === 0) return;
    result.push({
      role: 'assistant',
      phase: 'commentary',
      content: [TOOL_NOTES_HEADER, ...notes.map((note) => `- ${note}`)].join('\n'),
    });
    notes = [];
  }

  for (const message of storedMessages) {
    if (message.role === 'tool') {
      notes.push(toolRegistry.summarize(message.toolName, message.payload ?? {}));
      continue;
    }
    flushNotes();
    if (!message.content) continue;
    if (message.role === 'user') {
      result.push({ role: 'user', content: message.content });
    } else if (message.role === 'assistant') {
      result.push({ role: 'assistant', phase: 'final_answer', content: message.content });
    }
  }
  flushNotes();

  return result;
}

// Historial resumido, luego el contexto de la sesión y al final el mensaje actual completo.
export function buildAgentMessages({ history, toolRegistry, sessionContext, userText }) {
  return [
    ...toModelMessages(history, toolRegistry),
    { role: 'developer', content: sessionContext },
    { role: 'user', content: userText },
  ];
}
