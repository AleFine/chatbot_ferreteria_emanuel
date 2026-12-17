import { randomUUID } from 'node:crypto';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { buildContainer } from '../src/container.js';

const USAGE = 'npm run chat -- [--user=<id>] [--new] [--debug]';
// El esquema de customers acepta cualquier canal de hasta 20 caracteres; la CLI usa uno propio.
const CHANNEL = 'cli';
const DEFAULT_USER = 'cli-local';
const EXIT_COMMAND = '/salir';
const RESULT_PREVIEW_LENGTH = 300;

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        user: { type: 'string' },
        new: { type: 'boolean', default: false },
        debug: { type: 'boolean', default: false },
      },
    });
    if (values.user !== undefined && !values.user.trim()) return null;
    if (values.user !== undefined && values.new) return null;
    return values;
  } catch {
    return null;
  }
}

function print(text = '') {
  process.stdout.write(`${text}\n`);
}

function preview(value) {
  const text = JSON.stringify(value);
  return text.length > RESULT_PREVIEW_LENGTH ? `${text.slice(0, RESULT_PREVIEW_LENGTH)}…` : text;
}

function printDebug(agent) {
  if (!agent) {
    print('  [debug] respuesta determinista, sin llamar al modelo');
    return;
  }
  for (const entry of agent.trace) {
    const outcome = entry.error ? `error ${preview(entry.error)}` : preview(entry.result);
    print(
      `  [tool] ${entry.name} ${preview(entry.arguments)} (${entry.durationMs} ms) → ${outcome}`,
    );
  }
  const { usage } = agent;
  print(
    `  [tokens] entrada ${usage.inputTokens} (caché ${usage.cachedInputTokens}), ` +
      `salida ${usage.outputTokens} (razonamiento ${usage.reasoningTokens}), ` +
      `llamadas al modelo ${usage.modelCalls}, estado ${agent.status}`,
  );
}

async function chat({ container, externalUserId, debug }) {
  const interactive = Boolean(process.stdin.isTTY);
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: interactive,
  });
  rl.setPrompt('Tú: ');

  print(`Chat con el asistente de Ferretería Emanuel (usuario "${externalUserId}").`);
  print(`Escribe ${EXIT_COMMAND} para terminar.\n`);
  if (interactive) rl.prompt();

  for await (const line of rl) {
    const text = line.trim();
    if (text === EXIT_COMMAND) break;
    if (text) {
      // Con entrada por tubería se repite el mensaje para que la transcripción se lea completa.
      if (!interactive) print(`Tú: ${text}`);
      try {
        const result = await container.useCases.handleIncomingMessage({
          channel: CHANNEL,
          externalUserId,
          text,
          externalMessageId: `cli-${randomUUID()}`,
          event: 'message',
        });
        for (const reply of result.replies) print(`Asistente: ${reply}`);
        if (debug) printDebug(result.agent);
      } catch (err) {
        print(`Error: ${err.message}`);
      }
      print();
    }
    if (interactive) rl.prompt();
  }

  rl.close();
}

const options = readOptions();

if (!options) {
  process.stderr.write(`Opciones inválidas.\nUso: ${USAGE}\n`);
  process.exitCode = 1;
} else {
  let config;
  try {
    // Solo advertencias y errores, para no mezclar los logs con la conversación.
    config = loadConfig({ ...process.env, LOG_LEVEL: 'warn' });
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  }

  if (config) {
    const container = buildContainer(config);
    const externalUserId = options.new
      ? `cli-${randomUUID().slice(0, 8)}`
      : (options.user?.trim() ?? DEFAULT_USER);
    try {
      await chat({ container, externalUserId, debug: options.debug });
    } catch (err) {
      process.stderr.write(`Error inesperado: ${err.message}\n`);
      process.exitCode = 1;
    } finally {
      await container.close();
    }
  }
}
