import { FAQ_CASES, PRODUCT_CASES } from './lib/kb-eval-cases.js';
import { runKbTask } from './lib/kb-task.js';

const CANDIDATES = 3;

function formatScore(score) {
  return score === undefined ? '-' : score.toFixed(3);
}

function formatRate(hits, total) {
  const percent = total === 0 ? 0 : (hits / total) * 100;
  return `${hits}/${total} (${percent.toFixed(1)} %)`;
}

async function assertIndexed(index) {
  const hashes = await index.listContentHashes();
  if (hashes.size === 0) {
    throw new Error(`La colección "${index.collectionName}" está vacía; ejecuta npm run kb:index`);
  }
}

// El top-1 se evalúa sin umbral; "con umbral" exige además superar minScore, o no superarlo si no se
// espera ningún resultado.
function evaluateCase(suite, testCase, results) {
  const [top] = results;
  const isNegative = testCase.expected === null;
  const aboveThreshold = top !== undefined && top.score >= suite.minScore;
  const top1 = !isNegative && top !== undefined && suite.idOf(top) === testCase.expectedId;
  const withThreshold = isNegative ? !aboveThreshold : top1 && aboveThreshold;
  const expectedScore = results.find((result) => suite.idOf(result) === testCase.expectedId)?.score;

  return {
    isNegative,
    top1,
    withThreshold,
    row: {
      consulta: testCase.query,
      esperado: testCase.expected ?? '(ninguno)',
      'top-1': top ? suite.label(top) : '-',
      score: formatScore(top?.score),
      'score esperado': formatScore(expectedScore),
      'top-1 ok': isNegative ? '-' : top1 ? 'sí' : 'no',
      'con umbral': withThreshold ? 'sí' : 'no',
    },
  };
}

function printReport(suite, outcomes) {
  const positives = outcomes.filter((outcome) => !outcome.isNegative);
  process.stdout.write(`\n${suite.title} (umbral ${suite.minScore})\n`);
  console.table(outcomes.map((outcome) => outcome.row));
  process.stdout.write(
    `Acierto top-1: ${formatRate(positives.filter((o) => o.top1).length, positives.length)}\n` +
      `Acierto con umbral: ${formatRate(outcomes.filter((o) => o.withThreshold).length, outcomes.length)}\n`,
  );
}

await runKbTask(async ({ config, embedder, repositories, vectorIndexes }) => {
  const faqs = await repositories.faqs.findAll();
  const products = await repositories.products.findAll({ onlyActive: false });
  const faqIdByQuestion = new Map(faqs.map((faq) => [faq.question, faq.id]));
  const productIdBySku = new Map(products.map((product) => [product.sku, product.id]));
  const skuById = new Map(products.map((product) => [product.id, product.sku]));

  const suites = [
    {
      title: 'Preguntas frecuentes',
      index: vectorIndexes.faqs,
      minScore: config.knowledgeBase.faqs.minScore,
      cases: FAQ_CASES,
      resolveId: (question) => faqIdByQuestion.get(question),
      idOf: (result) => result.faqId,
      label: (result) => result.question,
    },
    {
      title: 'Productos',
      index: vectorIndexes.products,
      minScore: config.knowledgeBase.products.minScore,
      cases: PRODUCT_CASES,
      resolveId: (sku) => productIdBySku.get(sku),
      idOf: (result) => result.productId,
      label: (result) => skuById.get(result.productId) ?? `#${result.productId}`,
    },
  ];

  for (const suite of suites) {
    await assertIndexed(suite.index);
    suite.cases = suite.cases.map((testCase) => ({
      ...testCase,
      expectedId: testCase.expected === null ? null : suite.resolveId(testCase.expected),
    }));
    const unknown = suite.cases.filter((testCase) => testCase.expectedId === undefined);
    if (unknown.length > 0) {
      throw new Error(`Casos sin registro en MySQL: ${unknown.map((c) => c.expected).join(', ')}`);
    }
  }

  // Una sola llamada de embeddings para todas las consultas.
  const queries = suites.flatMap((suite) => suite.cases.map((testCase) => testCase.query));
  const vectors = await embedder.embed(queries);

  let position = 0;
  for (const suite of suites) {
    const outcomes = [];
    for (const testCase of suite.cases) {
      const results = await suite.index.search(vectors[position], { limit: CANDIDATES });
      outcomes.push(evaluateCase(suite, testCase, results));
      position += 1;
    }
    printReport(suite, outcomes);
  }
});
