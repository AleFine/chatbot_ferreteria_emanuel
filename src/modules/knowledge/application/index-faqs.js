import { syncVectorIndex } from '../../../shared/vector/index-sync.js';

export function buildFaqText({ question, answer }) {
  return `${question}\n${answer}`;
}

// Sincroniza el índice de FAQ con MySQL y devuelve { indexed, unchanged, removed }.
export function createIndexFaqs({ faqRepository, faqIndex, embedder }) {
  return async function indexFaqs({ force = false } = {}) {
    const faqs = await faqRepository.findAll();
    const documents = faqs.map((faq) => ({
      id: faq.id,
      text: buildFaqText(faq),
      fields: { category: faq.category, question: faq.question, answer: faq.answer },
    }));
    return syncVectorIndex({ documents, index: faqIndex, embedder, force });
  };
}
