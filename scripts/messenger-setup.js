import { loadConfig } from '../src/config/env.js';
import { createGraphApiClient } from '../src/modules/channels/messenger/infrastructure/graph-api-client.js';
import { createMessengerPageApi } from '../src/modules/channels/messenger/infrastructure/messenger-page-api.js';
import { runMessengerSetup } from './lib/messenger-setup.js';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

let config;
try {
  config = loadConfig();
} catch (err) {
  fail(err.message);
}

if (config && !config.messenger.pageAccessToken) {
  fail('Falta META_PAGE_ACCESS_TOKEN en .env: genera el token de la página en el panel de Meta');
} else if (config) {
  const { pageAccessToken, appSecret, graphApi: graphApiSettings } = config.messenger;
  const graphApi = createGraphApiClient({
    accessToken: pageAccessToken,
    appSecret,
    ...graphApiSettings,
  });
  try {
    await runMessengerSetup({
      pageApi: createMessengerPageApi({ graphApi }),
      write: (line) => process.stdout.write(`${line}\n`),
    });
  } catch (err) {
    const graphMessage = err.details?.graphMessage;
    fail(
      `✘ No se pudo configurar Messenger: ${err.message}${graphMessage ? ` (${graphMessage})` : ''}`,
    );
  }
}
