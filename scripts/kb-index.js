import { parseArgs } from 'node:util';
import { failUsage, runKbTask } from './lib/kb-task.js';

const USAGE = 'npm run kb:index -- [--force] [--only=faqs|products]';
const TARGETS = ['faqs', 'products'];

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        force: { type: 'boolean', default: false },
        only: { type: 'string' },
      },
    });
    return values.only === undefined || TARGETS.includes(values.only) ? values : null;
  } catch {
    return null;
  }
}

const options = readOptions();

if (!options) {
  failUsage('Opciones inválidas.', USAGE);
} else {
  await runKbTask(async ({ logger, useCases, vectorIndexes }) => {
    const targets = [
      { key: 'faqs', label: 'Preguntas frecuentes', run: useCases.indexFaqs },
      { key: 'products', label: 'Productos', run: useCases.indexProducts },
    ].filter((target) => !options.only || target.key === options.only);

    if (options.force) logger.info('Modo --force: se volverán a embeber todos los documentos');

    for (const { key, label, run } of targets) {
      const { indexed, unchanged, removed } = await run({ force: options.force });
      logger.info(
        `${label} (${vectorIndexes[key].collectionName}): ${indexed} indexados, ` +
          `${unchanged} sin cambios, ${removed} eliminados`,
      );
    }
  });
}
