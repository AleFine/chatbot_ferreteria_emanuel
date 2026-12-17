import { z } from 'zod';
import { ValidationError } from '../../../shared/errors/index.js';
import { isGreetingOnly } from '../domain/greeting.js';
import { FIRST_CONTACT_GREETING, RETURNING_GREETING } from '../domain/replies.js';
import { getStoreStatus } from '../domain/store-schedule.js';
import { buildSessionContext } from '../prompts/session-context.js';
import { buildSystemPrompt } from '../prompts/system-prompt.js';
import { buildAgentMessages } from './conversation-context.js';

export const MAX_MESSAGE_LENGTH = 4000;

const HOUR_MS = 3_600_000;

const inputSchema = z
  .object({
    channel: z.string().trim().min(1).max(20),
    externalUserId: z.string().trim().min(1).max(64),
    text: z.string().trim().max(MAX_MESSAGE_LENGTH).default(''),
    externalMessageId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .nullish()
      .transform((value) => value ?? null),
    event: z.enum(['message', 'get_started']).default('message'),
  })
  .refine((input) => input.event !== 'message' || input.text.length > 0, {
    message: 'El texto del mensaje no puede estar vacío',
    path: ['text'],
  });

const DUPLICATE_RESULT = Object.freeze({
  conversationId: null,
  replies: [],
  duplicate: true,
  agent: null,
});

function parseInput(input) {
  const result = inputSchema.safeParse(input);
  if (!result.success) {
    throw new ValidationError('El mensaje entrante no es válido', {
      details: result.error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
    });
  }
  return result.data;
}

function toToolPayload({ arguments: args, result, error, durationMs }) {
  return { arguments: args, ...(error ? { error } : { result }), durationMs };
}

/**
 * Atiende un mensaje entrante de cualquier canal:
 * { channel, externalUserId, text, externalMessageId?, event: 'message' | 'get_started' }
 * → { conversationId, replies, duplicate, agent }.
 * Los mensajes de un mismo cliente se procesan de a uno, en orden de llegada.
 */
export function createHandleIncomingMessage({
  customers,
  conversations,
  messages,
  runInTransaction,
  runAgent,
  toolRegistry,
  queue,
  contextWindowMessages,
  conversationIdleHours,
  logger,
  clock = () => new Date(),
  systemPrompt = buildSystemPrompt(),
}) {
  const idleLimitMs = conversationIdleHours * HOUR_MS;

  // Reutiliza la conversación activa salvo que lleve demasiado tiempo inactiva.
  async function resolveConversation(customerId, now) {
    const active = await conversations.findActiveByCustomerId(customerId);
    if (active && now.getTime() - active.lastMessageAt.getTime() <= idleLimitMs) return active;
    if (active) await conversations.close(active.id);
    return conversations.create(customerId);
  }

  // Guarda las respuestas y las llamadas a herramientas del turno en una sola transacción.
  async function persistTurn(conversationId, { greeting = null, trace = [], reply }) {
    await runInTransaction(async (tx) => {
      if (greeting) {
        await tx.messages.append({ conversationId, role: 'assistant', content: greeting });
      }
      for (const entry of trace) {
        await tx.messages.append({
          conversationId,
          role: 'tool',
          toolName: entry.name,
          toolCallId: entry.callId,
          payload: toToolPayload(entry),
        });
      }
      await tx.messages.append({ conversationId, role: 'assistant', content: reply });
      await tx.conversations.touch(conversationId, clock());
    });
  }

  async function answerWithAgent({ customer, created, conversationId, userMessageId, text, now }) {
    const recent = await messages.findRecentByConversationId(conversationId, contextWindowMessages);
    const sessionContext = buildSessionContext({
      now,
      storeStatus: getStoreStatus(now),
      customer,
      greetingSent: created,
    });

    const agent = await runAgent({
      instructions: systemPrompt,
      messages: buildAgentMessages({
        history: recent.filter((message) => message.id !== userMessageId),
        toolRegistry,
        sessionContext,
        userText: text,
      }),
      context: { customerId: customer.id, conversationId },
      cacheKey: `customer:${customer.id}`,
    });

    const greeting = created ? FIRST_CONTACT_GREETING : null;
    await persistTurn(conversationId, { greeting, trace: agent.trace, reply: agent.text });

    logger.info(
      {
        customerId: customer.id,
        conversationId,
        status: agent.status,
        tools: agent.trace.map((entry) => entry.name),
        usage: agent.usage,
      },
      'Mensaje atendido por el asistente',
    );

    return {
      conversationId,
      replies: greeting ? [greeting, agent.text] : [agent.text],
      duplicate: false,
      agent,
    };
  }

  async function handleMessage({ channel, externalUserId, text, externalMessageId, event }) {
    const now = clock();
    const { customer, created } = await customers.findOrCreate({
      channel,
      externalId: externalUserId,
    });

    if (externalMessageId && (await messages.existsByExternalId(externalMessageId))) {
      return DUPLICATE_RESULT;
    }

    const { id: conversationId } = await resolveConversation(customer.id, now);

    let userMessageId = null;
    if (text) {
      const appended = await messages.append({
        conversationId,
        role: 'user',
        content: text,
        externalId: externalMessageId,
      });
      if (appended.duplicate) return DUPLICATE_RESULT;
      userMessageId = appended.id;
    }

    // Saludo determinista: no se consulta al modelo.
    if (event === 'get_started' || (created && isGreetingOnly(text))) {
      const greeting = created ? FIRST_CONTACT_GREETING : RETURNING_GREETING;
      await persistTurn(conversationId, { reply: greeting });
      return { conversationId, replies: [greeting], duplicate: false, agent: null };
    }

    return answerWithAgent({ customer, created, conversationId, userMessageId, text, now });
  }

  return async function handleIncomingMessage(input) {
    const message = parseInput(input);
    return queue.run(`${message.channel}:${message.externalUserId}`, () => handleMessage(message));
  };
}
