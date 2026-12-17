import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { buildContainer } from './container.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function readConfigOrExit() {
  try {
    return loadConfig();
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
}

const config = readConfigOrExit();
const container = buildContainer(config);
const { logger, repositories, useCases } = container;
const app = createApp({
  config,
  logger,
  healthChecks: container.healthChecks,
  api: {
    handleIncomingMessage: useCases.handleIncomingMessage,
    products: repositories.products,
    orders: repositories.orders,
    conversations: repositories.conversations,
    messages: repositories.messages,
    pendingQuestions: repositories.pendingQuestions,
  },
});

const server = app.listen(config.port, (err) => {
  if (err) {
    logger.fatal({ err }, 'No se pudo iniciar el servidor HTTP');
    shutdown('startupError', 1);
    return;
  }
  logger.info(`Servidor escuchando en http://localhost:${config.port}`);
  if (!config.api.key) logger.warn('API_KEY no está definida: las rutas /api/v1 responden 503');
});

function closeServer() {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

let shuttingDown = false;

// Cierra el servidor y los recursos; fuerza la salida si se supera el tiempo límite.
async function shutdown(reason, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info({ reason }, 'Iniciando apagado ordenado');

  const forceExitTimer = setTimeout(() => {
    logger.error('Apagado forzado por tiempo de espera agotado');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  let code = exitCode;
  try {
    await closeServer();
    await container.close();
    logger.info('Apagado completado');
  } catch (err) {
    logger.error({ err }, 'Error durante el apagado');
    code = 1;
  }

  process.exit(code);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Promesa rechazada sin manejar');
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Excepción no capturada');
  shutdown('uncaughtException', 1);
});
