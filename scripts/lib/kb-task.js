import { loadConfig } from '../../src/config/env.js';
import { buildContainer } from '../../src/container.js';
import { assertOpenAIConfigured } from '../../src/shared/ai/openai-client.js';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

// Ejecuta una tarea de la base de conocimiento; exige OPENAI_API_KEY antes de tocar MySQL o Qdrant.
export async function runKbTask(task) {
  let config;
  try {
    config = loadConfig();
    assertOpenAIConfigured(config.openai);
  } catch (err) {
    fail(err.message);
    return;
  }

  const container = buildContainer(config);
  try {
    await task(container);
  } catch (err) {
    container.logger.error({ err }, err.message);
    process.exitCode = 1;
  } finally {
    await container.close();
  }
}

export function failUsage(message, usage) {
  fail(`${message}\nUso: ${usage}`);
}
