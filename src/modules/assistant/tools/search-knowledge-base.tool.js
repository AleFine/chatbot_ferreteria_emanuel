import { z } from 'zod';

const MAX_QUERY_LENGTH = 300;

const NOT_FOUND_NOTE =
  'No hay preguntas frecuentes relacionadas: la base de conocimiento no tiene esta información.';

export function createSearchKnowledgeBaseTool({ searchKnowledgeBase }) {
  return {
    name: 'search_knowledge_base',
    description: [
      'Busca en las preguntas frecuentes oficiales de Ferretería Emanuel.',
      'Úsala siempre antes de responder sobre horarios de atención, domingos y feriados, entregas a domicilio, métodos de pago, datos necesarios para un pedido, políticas de la tienda o dudas técnicas y de uso de productos (por ejemplo, para qué sirve el fierro corrugado o qué cemento conviene).',
      'No la uses para precios, stock o existencia de productos (para eso está search_products), ni para saludos, agradecimientos o temas ajenos a la ferretería.',
      'Devuelve las preguntas frecuentes más parecidas a la consulta: si ninguna responde lo que el cliente preguntó, la información no existe y corresponde usar register_pending_question.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'La duda del cliente como una pregunta breve y autocontenida, en español. Ejemplo: "¿Atienden los domingos?".',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({ query: z.string().trim().min(1).max(MAX_QUERY_LENGTH) }),

    async execute({ query }) {
      const results = await searchKnowledgeBase(query);
      if (results.length === 0) return { found: false, results: [], note: NOT_FOUND_NOTE };
      return {
        found: true,
        results: results.map(({ question, answer }) => ({ question, answer })),
      };
    },

    summarize({ query }, result) {
      if (!result?.found) return `"${query}" → sin resultados`;
      const answers = result.results.map(({ question, answer }) => `${question} ${answer}`);
      return `"${query}" → ${answers.join(' | ')}`;
    },
  };
}
