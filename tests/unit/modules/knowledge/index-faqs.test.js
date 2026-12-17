import { describe, expect, it } from 'vitest';
import {
  buildFaqText,
  createIndexFaqs,
} from '../../../../src/modules/knowledge/application/index-faqs.js';
import { createFakeEmbedder } from '../../helpers/fake-embedder.js';
import { createFakeVectorIndex } from '../../helpers/fake-vector-index.js';

const faqs = [
  {
    id: 1,
    category: 'hours',
    question: '¿Cuál es el horario de atención?',
    answer: 'Atendemos de lunes a sábado entre 8:00 a.m. y 6:00 p.m.',
  },
  {
    id: 2,
    category: 'services',
    question: '¿Qué métodos de pago aceptan?',
    answer: 'Aceptamos transferencias, Yape y Plin.',
  },
];

function setup({ rows = faqs, hashes } = {}) {
  const embedder = createFakeEmbedder();
  const faqIndex = createFakeVectorIndex({ hashes });
  const faqRepository = { findAll: async () => rows };
  const indexFaqs = createIndexFaqs({ faqRepository, faqIndex, embedder });
  return { embedder, faqIndex, indexFaqs };
}

describe('buildFaqText', () => {
  it('une pregunta y respuesta', () => {
    expect(buildFaqText(faqs[1])).toBe(
      '¿Qué métodos de pago aceptan?\nAceptamos transferencias, Yape y Plin.',
    );
  });
});

describe('createIndexFaqs', () => {
  it('indexa cada FAQ con su texto y los campos del payload', async () => {
    const { embedder, faqIndex, indexFaqs } = setup();

    const report = await indexFaqs();

    expect(report).toEqual({ indexed: 2, unchanged: 0, removed: 0 });
    expect(embedder.calls).toEqual([faqs.map(buildFaqText)]);
    expect(faqIndex.calls.upserted[0]).toMatchObject({
      id: 1,
      text: buildFaqText(faqs[0]),
      fields: { category: 'hours', question: faqs[0].question, answer: faqs[0].answer },
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('una segunda ejecución sin cambios no vuelve a embeber', async () => {
    const { embedder, faqIndex, indexFaqs } = setup();
    await indexFaqs();

    const report = await indexFaqs();

    expect(report).toEqual({ indexed: 0, unchanged: 2, removed: 0 });
    expect(embedder.calls).toHaveLength(1);
    expect(faqIndex.calls.upserted).toHaveLength(2);
  });

  it('re-embebe una FAQ si cambia su categoría aunque el texto sea el mismo', async () => {
    const first = setup();
    await first.indexFaqs();

    const changed = setup({
      rows: [{ ...faqs[0], category: 'services' }, faqs[1]],
      hashes: first.faqIndex.points,
    });
    const report = await changed.indexFaqs();

    expect(report).toEqual({ indexed: 1, unchanged: 1, removed: 0 });
    expect(changed.faqIndex.calls.upserted.map((entry) => entry.id)).toEqual([1]);
  });

  it('con force re-embebe todas las FAQ', async () => {
    const { embedder, indexFaqs } = setup();
    await indexFaqs();

    const report = await indexFaqs({ force: true });

    expect(report).toEqual({ indexed: 2, unchanged: 0, removed: 0 });
    expect(embedder.calls).toHaveLength(2);
  });

  it('elimina los puntos de FAQ que ya no existen en MySQL', async () => {
    const first = setup();
    await first.indexFaqs();

    const second = setup({ rows: [faqs[0]], hashes: first.faqIndex.points });
    const report = await second.indexFaqs();

    expect(report).toEqual({ indexed: 0, unchanged: 1, removed: 1 });
    expect(second.faqIndex.calls.removed).toEqual([2]);
  });
});
