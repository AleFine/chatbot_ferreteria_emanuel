import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApiApp, createFakeApi, TEST_API_KEY } from './helpers/api-app.js';

const createdAt = new Date('2026-12-17T15:00:00.000Z');

function get(app, path) {
  return request(app).get(path).set('X-API-Key', TEST_API_KEY);
}

function postChat(app, body) {
  return request(app).post('/api/v1/chat/messages').set('X-API-Key', TEST_API_KEY).send(body);
}

function order(overrides = {}) {
  return {
    id: 1,
    code: 'FE-ABC234',
    customerId: 7,
    conversationId: 70,
    customerName: 'Ana Torres',
    phone: '987654321',
    deliveryAddress: 'Av. Los Olivos 123',
    totalCents: 6550,
    status: 'pending',
    createdAt,
    updatedAt: createdAt,
    items: [
      {
        productId: 1,
        productName: 'Cemento',
        unitPriceCents: 2850,
        quantity: 2,
        subtotalCents: 5700,
      },
      { productId: 5, productName: 'Brocha', unitPriceCents: 850, quantity: 1, subtotalCents: 850 },
    ],
    ...overrides,
  };
}

describe('POST /api/v1/chat/messages', () => {
  it('devuelve las respuestas del caso de uso sin exponer los datos del agente', async () => {
    const api = createFakeApi({
      chatResult: {
        conversationId: 12,
        replies: ['Hola, ¿en qué puedo ayudarte hoy?', 'La brocha cuesta S/ 8.50.'],
        duplicate: false,
        agent: { status: 'completed', trace: [], usage: {} },
      },
    });

    const response = await postChat(buildApiApp({ api }), {
      userId: ' u-1 ',
      text: ' ¿Cuánto cuesta la brocha? ',
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      conversationId: 12,
      replies: ['Hola, ¿en qué puedo ayudarte hoy?', 'La brocha cuesta S/ 8.50.'],
      duplicate: false,
    });
    expect(api.handleIncomingMessage).toHaveBeenCalledWith({
      channel: 'api',
      externalUserId: 'u-1',
      text: '¿Cuánto cuesta la brocha?',
      externalMessageId: null,
      event: 'message',
    });
  });

  it('antepone el espacio de nombres del canal al messageId', async () => {
    const api = createFakeApi({
      chatResult: { conversationId: null, replies: [], duplicate: true, agent: null },
    });

    const response = await postChat(buildApiApp({ api }), {
      userId: 'u-1',
      text: 'hola',
      messageId: 'msg-001',
    });

    expect(response.body).toEqual({ conversationId: null, replies: [], duplicate: true });
    expect(api.handleIncomingMessage).toHaveBeenCalledWith(
      expect.objectContaining({ externalMessageId: 'api:msg-001' }),
    );
  });

  it.each([
    ['sin cuerpo', undefined, ''],
    ['con un arreglo', [], ''],
    ['sin texto', { userId: 'u-1' }, 'text'],
    ['con texto vacío', { userId: 'u-1', text: '   ' }, 'text'],
    ['con texto demasiado largo', { userId: 'u-1', text: 'a'.repeat(4001) }, 'text'],
    ['con userId numérico', { userId: 5, text: 'hola' }, 'userId'],
    ['con userId demasiado largo', { userId: 'u'.repeat(65), text: 'hola' }, 'userId'],
    [
      'con messageId demasiado largo',
      { userId: 'u', text: 'hola', messageId: 'm'.repeat(125) },
      'messageId',
    ],
  ])('responde 400 VALIDATION_ERROR %s', async (_, body, path) => {
    const api = createFakeApi();

    const response = await postChat(buildApiApp({ api }), body);

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ path, message: expect.any(String) })],
    });
    expect(api.handleIncomingMessage).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/conversations/:id/messages', () => {
  const api = () =>
    createFakeApi({
      conversations: [{ id: 3, customerId: 7, status: 'active' }],
      messages: [
        { id: 1, conversationId: 3, role: 'user', content: 'hola', createdAt },
        {
          id: 2,
          conversationId: 3,
          role: 'tool',
          content: null,
          toolName: 'search_products',
          toolCallId: 'call_1',
          payload: { arguments: { query: 'brocha' } },
          externalId: null,
          createdAt,
        },
        { id: 3, conversationId: 3, role: 'assistant', content: 'Cuesta S/ 8.50.', createdAt },
      ],
    });

  it('devuelve el historial sin las filas de herramientas por defecto', async () => {
    const response = await get(buildApiApp({ api: api() }), '/api/v1/conversations/3/messages');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [
        { id: 1, role: 'user', content: 'hola', createdAt: createdAt.toISOString() },
        {
          id: 3,
          role: 'assistant',
          content: 'Cuesta S/ 8.50.',
          createdAt: createdAt.toISOString(),
        },
      ],
    });
  });

  it('incluye las herramientas con su nombre y payload con includeTools=true', async () => {
    const response = await get(
      buildApiApp({ api: api() }),
      '/api/v1/conversations/3/messages?includeTools=true',
    );

    expect(response.body.data.map((message) => message.role)).toEqual([
      'user',
      'tool',
      'assistant',
    ]);
    expect(response.body.data[1]).toEqual({
      id: 2,
      role: 'tool',
      toolName: 'search_products',
      payload: { arguments: { query: 'brocha' } },
      createdAt: createdAt.toISOString(),
    });
  });

  it('responde 404 NOT_FOUND si la conversación no existe', async () => {
    const fakes = api();

    const response = await get(buildApiApp({ api: fakes }), '/api/v1/conversations/99/messages');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(fakes.messages.findByConversationId).not.toHaveBeenCalled();
  });

  it.each([
    ['/api/v1/conversations/abc/messages', 'id'],
    ['/api/v1/conversations/0/messages', 'id'],
    ['/api/v1/conversations/-3/messages', 'id'],
    ['/api/v1/conversations/3/messages?includeTools=si', 'includeTools'],
  ])('responde 400 VALIDATION_ERROR en %s', async (path, field) => {
    const response = await get(buildApiApp({ api: api() }), path);

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([expect.objectContaining({ path: field })]);
  });
});

describe('GET /api/v1/products', () => {
  it('devuelve el catálogo con precio en céntimos y en texto, stock y estado', async () => {
    const product = {
      id: 1,
      sku: 'BRO-3',
      name: 'Brocha 3"',
      description: 'Brocha de cerdas naturales',
      searchTerms: 'pincel',
      unit: 'unidad',
      priceCents: 850,
      stock: 4,
      isActive: true,
    };
    const api = createFakeApi({
      products: [product, { ...product, id: 2, sku: 'OLD-1', isActive: false, stock: 0 }],
    });

    const response = await get(buildApiApp({ api }), '/api/v1/products');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([
      {
        id: 1,
        sku: 'BRO-3',
        name: 'Brocha 3"',
        description: 'Brocha de cerdas naturales',
        unit: 'unidad',
        priceCents: 850,
        price: 'S/ 8.50',
        stock: 4,
        isActive: true,
      },
      expect.objectContaining({ id: 2, isActive: false, stock: 0 }),
    ]);
  });
});

describe('GET /api/v1/orders', () => {
  const orders = [
    order({ id: 3, code: 'FE-CCC333' }),
    order({ id: 2, code: 'FE-BBB222', status: 'cancelled' }),
    order({ id: 1, code: 'FE-AAA222', customerId: 8 }),
  ];

  it('pagina con los valores por defecto y resume cada pedido', async () => {
    const response = await get(buildApiApp({ api: createFakeApi({ orders }) }), '/api/v1/orders');

    expect(response.status).toBe(200);
    expect(response.body.pagination).toEqual({ limit: 20, offset: 0, total: 3 });
    expect(response.body.data).toHaveLength(3);
    expect(response.body.data[0]).toEqual({
      id: 3,
      code: 'FE-CCC333',
      status: 'pending',
      customerId: 7,
      conversationId: 70,
      customerName: 'Ana Torres',
      phone: '987654321',
      deliveryAddress: 'Av. Los Olivos 123',
      totalCents: 6550,
      total: 'S/ 65.50',
      itemCount: 2,
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
    });
  });

  it('aplica los filtros y la página solicitada', async () => {
    const api = createFakeApi({ orders });

    const response = await get(
      buildApiApp({ api }),
      '/api/v1/orders?status=pending&customerId=7&limit=1&offset=1',
    );

    expect(api.orders.list).toHaveBeenCalledWith({
      status: 'pending',
      customerId: 7,
      limit: 1,
      offset: 1,
    });
    expect(response.body.pagination).toEqual({ limit: 1, offset: 1, total: 1 });
    expect(response.body.data).toEqual([]);
  });

  it.each([
    ['status=perdido', 'status'],
    ['customerId=abc', 'customerId'],
    ['limit=0', 'limit'],
    ['limit=101', 'limit'],
    ['limit=1.5', 'limit'],
    ['offset=-1', 'offset'],
    ['limit=1&limit=2', 'limit'],
  ])('responde 400 VALIDATION_ERROR con %s', async (query, field) => {
    const api = createFakeApi({ orders });

    const response = await get(buildApiApp({ api }), `/api/v1/orders?${query}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual([
      expect.objectContaining({ path: field, message: expect.any(String) }),
    ]);
    expect(api.orders.list).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/orders/:code', () => {
  it('devuelve el detalle con sus ítems y acepta el código en minúsculas', async () => {
    const api = createFakeApi({ orders: [order()] });

    const response = await get(buildApiApp({ api }), '/api/v1/orders/fe-abc234');

    expect(response.status).toBe(200);
    expect(api.orders.findByCode).toHaveBeenCalledWith('FE-ABC234');
    expect(response.body.data).toMatchObject({ code: 'FE-ABC234', total: 'S/ 65.50' });
    expect(response.body.data.items).toEqual([
      {
        productId: 1,
        productName: 'Cemento',
        quantity: 2,
        unitPriceCents: 2850,
        unitPrice: 'S/ 28.50',
        subtotalCents: 5700,
        subtotal: 'S/ 57.00',
      },
      expect.objectContaining({ productId: 5, unitPrice: 'S/ 8.50', subtotal: 'S/ 8.50' }),
    ]);
  });

  it('responde 404 NOT_FOUND si el pedido no existe', async () => {
    const response = await get(buildApiApp(), '/api/v1/orders/FE-ZZZ999');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('responde 400 VALIDATION_ERROR con un código mal formado', async () => {
    const api = createFakeApi();

    const response = await get(buildApiApp({ api }), '/api/v1/orders/FE-0000');

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([expect.objectContaining({ path: 'code' })]);
    expect(api.orders.findByCode).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/pending-questions', () => {
  const pendingQuestions = [
    { id: 1, customerId: 7, conversationId: 3, question: '¿Venden PVC?', status: 'open' },
    { id: 2, customerId: 7, conversationId: 3, question: '¿Hacen factura?', status: 'answered' },
    { id: 3, customerId: 8, conversationId: null, question: '¿Tienen parqueo?', status: 'open' },
  ].map((question) => ({ answer: null, createdAt, answeredAt: null, ...question }));

  it('filtra por estado y devuelve la paginación', async () => {
    const api = createFakeApi({ pendingQuestions });

    const response = await get(
      buildApiApp({ api }),
      '/api/v1/pending-questions?status=open&limit=1',
    );

    expect(response.status).toBe(200);
    expect(api.pendingQuestions.list).toHaveBeenCalledWith({ status: 'open', limit: 1, offset: 0 });
    expect(response.body).toEqual({
      data: [
        {
          id: 1,
          status: 'open',
          question: '¿Venden PVC?',
          answer: null,
          customerId: 7,
          conversationId: 3,
          createdAt: createdAt.toISOString(),
          answeredAt: null,
        },
      ],
      pagination: { limit: 1, offset: 0, total: 2 },
    });
  });

  it('responde 400 VALIDATION_ERROR con un estado desconocido', async () => {
    const response = await get(buildApiApp(), '/api/v1/pending-questions?status=closed');

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([expect.objectContaining({ path: 'status' })]);
  });
});

describe('rutas desconocidas de la API', () => {
  it('responde 404 NOT_FOUND con la clave correcta', async () => {
    const response = await get(buildApiApp(), '/api/v1/no-existe');

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({ code: 'NOT_FOUND', requestId: expect.any(String) });
  });
});
