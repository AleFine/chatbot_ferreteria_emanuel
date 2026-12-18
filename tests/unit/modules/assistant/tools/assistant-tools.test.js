import { describe, expect, it, vi } from 'vitest';
import { UNKNOWN_INFORMATION_REPLY } from '../../../../../src/modules/assistant/domain/replies.js';
import { createListCatalogTool } from '../../../../../src/modules/assistant/tools/list-catalog.tool.js';
import { createRegisterPendingQuestionTool } from '../../../../../src/modules/assistant/tools/register-pending-question.tool.js';
import { createSearchKnowledgeBaseTool } from '../../../../../src/modules/assistant/tools/search-knowledge-base.tool.js';
import { createSearchProductsTool } from '../../../../../src/modules/assistant/tools/search-products.tool.js';

describe('search_knowledge_base', () => {
  const faq = {
    faqId: 10,
    category: 'hours',
    question: '¿Atienden los domingos o feriados?',
    answer: 'No atendemos domingos ni feriados.',
    score: 0.71,
  };

  it('devuelve solo la pregunta y la respuesta de cada FAQ encontrada', async () => {
    const searchKnowledgeBase = vi.fn(async () => [faq]);
    const tool = createSearchKnowledgeBaseTool({ searchKnowledgeBase });

    const result = await tool.execute({ query: '¿abren el domingo?' });

    expect(searchKnowledgeBase).toHaveBeenCalledWith('¿abren el domingo?');
    expect(result).toEqual({
      found: true,
      results: [{ question: faq.question, answer: faq.answer }],
    });
  });

  it('indica que la información no existe cuando no hay resultados', async () => {
    const tool = createSearchKnowledgeBaseTool({ searchKnowledgeBase: async () => [] });

    const result = await tool.execute({ query: '¿tienen estacionamiento?' });

    expect(result).toEqual({ found: false, results: [], note: expect.stringMatching(/no tiene/) });
  });

  it('valida que la consulta no esté vacía', () => {
    const tool = createSearchKnowledgeBaseTool({ searchKnowledgeBase: async () => [] });

    expect(tool.argsSchema.safeParse({ query: '  ' }).success).toBe(false);
    expect(tool.argsSchema.safeParse({ query: 'horario' }).success).toBe(true);
  });

  it('resume la consulta y sus respuestas', () => {
    const tool = createSearchKnowledgeBaseTool({ searchKnowledgeBase: async () => [] });

    expect(
      tool.summarize(
        { query: '¿abren el domingo?' },
        { found: true, results: [{ question: faq.question, answer: faq.answer }] },
      ),
    ).toBe(`"¿abren el domingo?" → ${faq.question} ${faq.answer}`);
    expect(tool.summarize({ query: 'x' }, { found: false, results: [] })).toBe(
      '"x" → sin resultados',
    );
  });
});

describe('search_products', () => {
  const drill = {
    id: 6,
    sku: 'TAL-PERCUTOR-710W',
    name: 'Taladro Percutor 1/2" 710W (marca Truper)',
    description: 'Taladro eléctrico.',
    unit: 'unidad',
    priceCents: 18900,
    price: 'S/ 189.00',
    stock: 3,
    inStock: true,
    score: 0.62,
  };

  it('devuelve un resultado compacto con el precio ya formateado', async () => {
    const searchProducts = vi.fn(async () => [
      drill,
      { ...drill, id: 9, stock: 0, inStock: false },
    ]);
    const tool = createSearchProductsTool({ searchProducts });

    const result = await tool.execute({ query: 'taladro' });

    expect(searchProducts).toHaveBeenCalledWith('taladro');
    expect(result).toEqual({
      found: true,
      products: [
        { id: 6, name: drill.name, unit: 'unidad', price: 'S/ 189.00', stock: 3, available: true },
        { id: 9, name: drill.name, unit: 'unidad', price: 'S/ 189.00', stock: 0, available: false },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/priceCents|sku|score/);
  });

  it('deja claro que el producto no está en catálogo cuando no hay resultados', async () => {
    const tool = createSearchProductsTool({ searchProducts: async () => [] });

    const result = await tool.execute({ query: 'laptop' });

    expect(result).toEqual({
      found: false,
      products: [],
      note: expect.stringMatching(/no está en catálogo/),
    });
  });

  it('pide en su descripción el nombre genérico del producto y una búsqueda por producto', () => {
    const tool = createSearchProductsTool({ searchProducts: async () => [] });

    expect(tool.parameters.properties.query.description).toMatch(/Nombre genérico/);
    expect(tool.parameters.properties.query.description).toMatch(/taladro/);
    expect(tool.description).toMatch(/una llamada por cada producto/);
    expect(tool.description).toMatch(/nunca inventes productos/);
  });

  it('resume los productos conservando sus ids', () => {
    const tool = createSearchProductsTool({ searchProducts: async () => [] });

    const summary = tool.summarize(
      { query: 'taladro' },
      {
        found: true,
        products: [{ id: 6, name: 'Taladro', unit: 'unidad', price: 'S/ 189.00', stock: 3 }],
      },
    );

    expect(summary).toBe('"taladro" → #6 Taladro, S/ 189.00 por unidad, stock 3');
  });
});

describe('list_catalog', () => {
  const cement = {
    id: 1,
    name: 'Cemento Portland Tipo I (Bolsa 42.5 kg)',
    unit: 'bolsa',
    priceCents: 2850,
    price: 'S/ 28.50',
    stock: 10,
    inStock: true,
  };
  const gloves = {
    id: 9,
    name: 'Guantes de Seguridad de Nitrilo (par)',
    unit: 'par',
    priceCents: 1150,
    price: 'S/ 11.50',
    stock: 0,
    inStock: false,
  };

  it('no recibe argumentos y cumple el modo estricto', () => {
    const tool = createListCatalogTool({ listCatalog: async () => [] });

    expect(tool.parameters).toEqual({
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    });
    expect(tool.argsSchema.safeParse({}).success).toBe(true);
    expect(tool.argsSchema.safeParse({ category: 'pinturas' }).success).toBe(false);
  });

  it('devuelve la lista compacta con el precio en texto y la disponibilidad', async () => {
    const listCatalog = vi.fn(async () => [cement, gloves]);
    const tool = createListCatalogTool({ listCatalog });

    const result = await tool.execute({});

    expect(listCatalog).toHaveBeenCalledOnce();
    expect(result).toEqual({
      products: [
        { id: 1, name: cement.name, unit: 'bolsa', price: 'S/ 28.50', available: true },
        { id: 9, name: gloves.name, unit: 'par', price: 'S/ 11.50', available: false },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/priceCents|stock/);
  });

  it('avisa cuando no hay productos activos', async () => {
    const tool = createListCatalogTool({ listCatalog: async () => [] });

    expect(await tool.execute({})).toEqual({
      products: [],
      note: expect.stringMatching(/no tiene productos activos/),
    });
  });

  it('indica cuándo usarla y deriva los productos concretos a search_products', () => {
    const tool = createListCatalogTool({ listCatalog: async () => [] });

    expect(tool.description).toMatch(/qué productos venden/);
    expect(tool.description).toMatch(/categoría/);
    expect(tool.description).toMatch(/No la uses para un producto concreto/);
    expect(tool.description).toMatch(/search_products/);
  });

  it('resume los productos conservando sus ids', () => {
    const tool = createListCatalogTool({ listCatalog: async () => [] });

    expect(
      tool.summarize(
        {},
        { products: [{ id: 1, name: 'Cemento', unit: 'bolsa', price: 'S/ 28.50' }] },
      ),
    ).toBe('catálogo: #1 Cemento, S/ 28.50 por bolsa');
    expect(tool.summarize({}, { products: [] })).toBe('catálogo sin productos activos');
  });
});

describe('register_pending_question', () => {
  it('registra la pregunta con el cliente y la conversación y devuelve la frase exacta', async () => {
    const pendingQuestionRepository = { create: vi.fn(async () => ({ id: 42 })) };
    const tool = createRegisterPendingQuestionTool({ pendingQuestionRepository });

    const result = await tool.execute(
      { question: '¿Tienen estacionamiento?' },
      { customerId: 7, conversationId: 70 },
    );

    expect(pendingQuestionRepository.create).toHaveBeenCalledWith({
      customerId: 7,
      conversationId: 70,
      question: '¿Tienen estacionamiento?',
    });
    expect(result).toEqual({
      registered: true,
      pendingQuestionId: 42,
      replyToCustomer: UNKNOWN_INFORMATION_REPLY,
    });
  });

  it('rechaza una pregunta vacía', () => {
    const tool = createRegisterPendingQuestionTool({ pendingQuestionRepository: {} });

    expect(tool.argsSchema.safeParse({ question: '' }).success).toBe(false);
  });
});
