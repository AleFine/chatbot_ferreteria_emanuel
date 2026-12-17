// Repositorios en memoria de clientes, conversaciones y mensajes con el contrato de los de MySQL.
export function createInMemoryChatStore({ now = () => new Date() } = {}) {
  const customers = [];
  const conversations = [];
  const messages = [];
  let sequence = 0;
  const nextId = () => (sequence += 1);

  const customerRepository = {
    async findOrCreate({ channel, externalId }) {
      const existing = customers.find((c) => c.channel === channel && c.externalId === externalId);
      if (existing) return { customer: { ...existing }, created: false };
      const customer = {
        id: nextId(),
        channel,
        externalId,
        fullName: null,
        phone: null,
        address: null,
      };
      customers.push(customer);
      return { customer: { ...customer }, created: true };
    },
  };

  const conversationRepository = {
    async findActiveByCustomerId(customerId) {
      const active = conversations
        .filter((c) => c.customerId === customerId && c.status === 'active')
        .sort((a, b) => b.lastMessageAt - a.lastMessageAt || b.id - a.id);
      return active[0] ? { ...active[0] } : null;
    },
    async create(customerId) {
      const at = now();
      const conversation = {
        id: nextId(),
        customerId,
        status: 'active',
        startedAt: at,
        lastMessageAt: at,
      };
      conversations.push(conversation);
      return { ...conversation };
    },
    async touch(id, at = now()) {
      conversations.find((c) => c.id === id).lastMessageAt = at;
    },
    async close(id) {
      conversations.find((c) => c.id === id).status = 'closed';
    },
  };

  const messageRepository = {
    async append({
      conversationId,
      role,
      content = null,
      toolName = null,
      toolCallId = null,
      payload = null,
      externalId = null,
    }) {
      if (externalId !== null && messages.some((m) => m.externalId === externalId)) {
        return { id: null, duplicate: true };
      }
      const message = {
        id: nextId(),
        conversationId,
        role,
        content,
        toolName,
        toolCallId,
        payload: payload === null ? null : structuredClone(payload),
        externalId,
        createdAt: now(),
      };
      messages.push(message);
      return { id: message.id, duplicate: false };
    },
    async existsByExternalId(externalId) {
      return messages.some((m) => m.externalId === externalId);
    },
    async findRecentByConversationId(conversationId, limit) {
      return messages
        .filter((m) => m.conversationId === conversationId)
        .slice(-limit)
        .map((m) => ({ ...m }));
    },
  };

  async function runInTransaction(work) {
    return work({ messages: messageRepository, conversations: conversationRepository });
  }

  return {
    customers,
    conversations,
    messages,
    repositories: {
      customers: customerRepository,
      conversations: conversationRepository,
      messages: messageRepository,
    },
    runInTransaction,
  };
}
