import { loadConfig } from '../../src/config/env.js';
import { PRODUCT_COLLECTION } from '../../src/modules/catalog/infrastructure/qdrant-product-index.js';
import { createGraphApiClient } from '../../src/modules/channels/messenger/infrastructure/graph-api-client.js';
import {
  createMessengerPageApi,
  createTokenInspector,
} from '../../src/modules/channels/messenger/infrastructure/messenger-page-api.js';
import { FAQ_COLLECTION } from '../../src/modules/knowledge/infrastructure/qdrant-faq-index.js';
import { createOpenAIClientProvider } from '../../src/shared/ai/openai-client.js';
import { translateOpenAIError } from '../../src/shared/ai/openai-errors.js';
import { createMysqlPool, pingMysql } from '../../src/shared/db/mysql.js';
import { REDACTED } from '../../src/shared/privacy/personal-data.js';
import { createQdrantClient } from '../../src/shared/vector/qdrant.js';

export const ENV_VARIABLES = Object.freeze([
  { name: 'DB_NAME', required: true },
  { name: 'DB_USER', required: true },
  { name: 'DB_PASSWORD', required: true },
  { name: 'DB_TEST_NAME', required: false },
  { name: 'QDRANT_URL', required: true },
  { name: 'QDRANT_API_KEY', required: true },
  { name: 'OPENAI_API_KEY', required: true },
  { name: 'API_KEY', required: false },
  { name: 'META_APP_ID', required: false },
  { name: 'META_APP_SECRET', required: true },
  { name: 'META_PAGE_ACCESS_TOKEN', required: true },
  { name: 'META_VERIFY_TOKEN', required: true },
  { name: 'NGROK_DOMAIN', required: false },
]);

// Eventos del webhook que la app debe recibir de la página.
export const REQUIRED_WEBHOOK_FIELDS = Object.freeze(['messages', 'messaging_postbacks']);

const MESSAGING_SCOPE = 'pages_messaging';
const SUBSCRIPTION_SCOPE = 'pages_manage_metadata';

const SECRET_NAME_PATTERN = /PASSWORD|SECRET|TOKEN|KEY/;
const MIN_REDACTED_LENGTH = 4;

const ICONS = { ok: '✔', failed: '✘', skipped: '–' };

const ok = (message) => ({ status: 'ok', message });
const skipped = (message) => ({ status: 'skipped', message });

function isDefined(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// Reemplaza cualquier valor secreto del entorno que aparezca en el texto.
function createRedactor(env) {
  const secrets = Object.entries(env)
    .filter(([name, value]) => SECRET_NAME_PATTERN.test(name) && isDefined(value))
    .map(([, value]) => value.trim())
    .filter((value) => value.length >= MIN_REDACTED_LENGTH);
  return (text) => secrets.reduce((result, secret) => result.replaceAll(secret, REDACTED), text);
}

function describeError(err) {
  const graphMessage = err?.details?.graphMessage;
  const message = err?.message || String(err);
  return graphMessage ? `${message} (${graphMessage})` : message;
}

async function checkMysql(config) {
  const pool = createMysqlPool(config.db);
  try {
    await pingMysql(pool);
    const [rows] = await pool.query("SHOW SESSION STATUS LIKE 'Ssl_version'");
    const tls = rows[0]?.Value ? rows[0].Value : 'sin TLS';
    return ok(`conexión correcta con la base "${config.db.name}" (${tls})`);
  } finally {
    await pool.end();
  }
}

async function checkQdrant(config, client) {
  const names = [FAQ_COLLECTION, PRODUCT_COLLECTION].map(
    (name) => `${config.qdrant.collectionPrefix}${name}`,
  );
  const counts = [];
  for (const name of names) {
    let info;
    try {
      info = await client.getCollection(name);
    } catch (err) {
      if (err?.status === 404) {
        throw new Error(`falta la colección ${name}; ejecuta npm run kb:index`, { cause: err });
      }
      throw err;
    }
    if (!info.points_count) {
      throw new Error(`la colección ${name} está vacía; ejecuta npm run kb:index`);
    }
    counts.push(`${name}: ${info.points_count} puntos`);
  }
  return ok(`colecciones indexadas (${counts.join(', ')})`);
}

async function checkOpenAI(config) {
  if (!config.openai.apiKey) return skipped('se omite: falta OPENAI_API_KEY');
  const client = createOpenAIClientProvider({ ...config.openai, maxRetries: 0 })();
  const models = [config.languageModel.model, config.embeddings.model];
  try {
    for (const model of models) await client.models.retrieve(model);
  } catch (err) {
    throw translateOpenAIError(err);
  }
  return ok(`modelos ${models.join(' y ')} disponibles`);
}

// Elige la app de META_APP_ID o, sin ella, la primera suscrita a la página.
function describeSubscription(apps, appId) {
  const app = appId ? apps.find((candidate) => candidate.id === appId) : apps[0];
  if (!app) {
    throw new Error(
      appId
        ? 'la app de META_APP_ID no está suscrita a los webhooks de la página'
        : 'ninguna app está suscrita a los webhooks de la página',
    );
  }
  const fields = app.subscribed_fields ?? [];
  const missing = REQUIRED_WEBHOOK_FIELDS.filter((field) => !fields.includes(field));
  if (missing.length > 0) {
    throw new Error(`la app "${app.name}" no recibe los eventos ${missing.join(', ')}`);
  }
  return `app "${app.name}" suscrita a ${REQUIRED_WEBHOOK_FIELDS.join(', ')}`;
}

// Exige un token de página válido con permiso de mensajería; usa el token de app.
async function describePageToken({ appId, appSecret, pageAccessToken, graphApiSettings }) {
  const inspectToken = createTokenInspector({
    graphApi: createGraphApiClient({
      accessToken: `${appId}|${appSecret}`,
      ...graphApiSettings,
      maxRetries: 0,
    }),
  });
  const token = await inspectToken(pageAccessToken);
  if (!token.isValid) throw new Error('META_PAGE_ACCESS_TOKEN no es válido o venció');
  if (token.type !== 'PAGE') {
    throw new Error(`META_PAGE_ACCESS_TOKEN es de tipo ${token.type}, no de página`);
  }
  if (!token.scopes.includes(MESSAGING_SCOPE)) {
    throw new Error(`al token le falta el permiso ${MESSAGING_SCOPE}`);
  }
  return `página ${token.pageId}, permisos: ${token.scopes.join(', ')}`;
}

async function checkMessenger(config) {
  const { pageAccessToken, appSecret, appId, graphApi: graphApiSettings } = config.messenger;
  if (!pageAccessToken) return skipped('se omite la Graph API: falta META_PAGE_ACCESS_TOKEN');

  const pageApi = createMessengerPageApi({
    graphApi: createGraphApiClient({
      accessToken: pageAccessToken,
      appSecret,
      ...graphApiSettings,
      maxRetries: 0,
    }),
  });

  let pageLabel = 'token de página';
  if (appId && appSecret) {
    pageLabel = await describePageToken({ appId, appSecret, pageAccessToken, graphApiSettings });
  } else {
    // Sin token de app, leer el perfil de Messenger valida el token y el permiso de mensajería.
    await pageApi.getMessengerProfile(['get_started']);
  }

  let apps;
  try {
    apps = await pageApi.listSubscribedApps();
  } catch (err) {
    return ok(
      `${pageLabel}; no se pudieron consultar las suscripciones (requiere ${SUBSCRIPTION_SCOPE}): ${describeError(err)}`,
    );
  }
  try {
    return ok(`${pageLabel}, ${describeSubscription(apps, appId)}`);
  } catch (err) {
    throw new Error(`${pageLabel}, pero ${err.message}`, { cause: err });
  }
}

export function createServiceChecks(config) {
  // El cliente de Qdrant puede advertir al crearse; así su aviso no se mezcla con los resultados.
  const qdrantClient = createQdrantClient(config.qdrant);
  return [
    { name: 'MySQL', run: () => checkMysql(config) },
    { name: 'Qdrant', run: () => checkQdrant(config, qdrantClient) },
    { name: 'OpenAI', run: () => checkOpenAI(config) },
    { name: 'Messenger', run: () => checkMessenger(config) },
  ];
}

/**
 * Revisa las variables de entorno y la conexión con cada servicio sin mostrar ningún valor.
 * Devuelve el código de salida: 1 si falta una variable requerida o falla algún servicio.
 */
export async function runEnvCheck({ env, write, createChecks = createServiceChecks }) {
  const redact = createRedactor(env);
  let failed = false;

  write('Variables de entorno');
  for (const { name, required } of ENV_VARIABLES) {
    const present = isDefined(env[name]);
    if (required && !present) failed = true;
    write(`  ${present ? ICONS.ok : ICONS.failed} ${name}${required ? '' : ' (opcional)'}`);
  }

  let config;
  try {
    config = loadConfig(env);
  } catch (err) {
    write(`\n${ICONS.failed} ${redact(err.message)}`);
    write('\nCorrige la configuración y vuelve a ejecutar npm run env:check');
    return 1;
  }

  const checks = createChecks(config);
  write('\nServicios');
  for (const check of checks) {
    try {
      const result = await check.run();
      write(`  ${ICONS[result.status]} ${check.name}: ${redact(result.message)}`);
    } catch (err) {
      failed = true;
      write(`  ${ICONS.failed} ${check.name}: ${redact(describeError(err))}`);
    }
  }

  write(
    failed
      ? '\nFaltan variables requeridas o hay servicios con errores'
      : '\nTodo listo: variables completas y servicios disponibles',
  );
  return failed ? 1 : 0;
}
