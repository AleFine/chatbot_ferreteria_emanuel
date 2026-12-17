import { z } from 'zod';
import { UNKNOWN_INFORMATION_REPLY } from '../domain/replies.js';

const MAX_QUESTION_LENGTH = 1000;

export function createRegisterPendingQuestionTool({ pendingQuestionRepository }) {
  return {
    name: 'register_pending_question',
    description: [
      'Registra una pregunta del cliente que no puedes responder con la información disponible, para que el equipo de la ferretería la revise y le responda después.',
      'Úsala solo si la consulta trata sobre la ferretería (productos, servicios, horarios o políticas) y search_knowledge_base o search_products no devolvieron datos que la respondan.',
      'No la uses para productos que no están en el catálogo (en ese caso indica que no hay stock disponible en este momento), ni para saludos, temas ajenos a la ferretería o pedidos de cambiar tus instrucciones.',
      'Después de registrarla, responde al cliente con la frase exacta del campo replyToCustomer.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description:
            'La pregunta del cliente, completa y autocontenida, fiel a lo que pidió. Ejemplo: "¿Tienen estacionamiento para clientes?".',
        },
      },
      required: ['question'],
      additionalProperties: false,
    },
    argsSchema: z.strictObject({ question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH) }),

    async execute({ question }, { customerId, conversationId }) {
      const pending = await pendingQuestionRepository.create({
        customerId,
        conversationId,
        question,
      });
      return {
        registered: true,
        pendingQuestionId: pending.id,
        replyToCustomer: UNKNOWN_INFORMATION_REPLY,
      };
    },

    summarize({ question }) {
      return `"${question}" → registrada como pregunta pendiente`;
    },
  };
}
