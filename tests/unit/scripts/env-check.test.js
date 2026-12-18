import { describe, expect, it } from 'vitest';
import { ENV_VARIABLES, runEnvCheck } from '../../../scripts/lib/env-check.js';

const ENV = {
  NODE_ENV: 'test',
  DB_NAME: 'base-valor-unico',
  DB_USER: 'usuario-valor-unico',
  DB_PASSWORD: 'clave-db-valor-unico',
  DB_TEST_NAME: 'base-pruebas-valor-unico',
  QDRANT_URL: 'http://qdrant-valor-unico:6333',
  QDRANT_API_KEY: 'qdrant-key-valor-unico',
  OPENAI_API_KEY: 'sk-openai-valor-unico',
  API_KEY: 'api-key-valor-unico-0123456789abcdef',
  META_APP_ID: '998877665544',
  META_APP_SECRET: 'meta-secret-valor-unico',
  META_PAGE_ACCESS_TOKEN: 'EAA-token-valor-unico',
  META_VERIFY_TOKEN: 'verify-token-valor-unico',
  NGROK_DOMAIN: 'dominio-valor-unico.ngrok-free.dev',
};

const passing = (name) => ({ name, run: async () => ({ status: 'ok', message: 'disponible' }) });

async function run(env, checks = [passing('MySQL'), passing('Qdrant')]) {
  const lines = [];
  const exitCode = await runEnvCheck({
    env,
    write: (line) => lines.push(line),
    createChecks: () => checks,
  });
  return { exitCode, output: lines.join('\n') };
}

function omit(source, keys) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));
}

describe('runEnvCheck', () => {
  it('marca cada variable con ✔ sin imprimir ningún valor', async () => {
    const { exitCode, output } = await run(ENV);

    expect(exitCode).toBe(0);
    for (const { name } of ENV_VARIABLES) expect(output).toMatch(new RegExp(`✔ ${name}\\b`));
    for (const value of Object.values(ENV).filter((value) => value.length > 4)) {
      expect(output).not.toContain(value);
    }
    expect(output).toContain('✔ MySQL: disponible');
    expect(output).toContain('Todo listo');
  });

  it('termina con 1 y marca con ✘ las variables requeridas que faltan', async () => {
    const { exitCode, output } = await run({
      ...omit(ENV, ['META_APP_SECRET']),
      META_PAGE_ACCESS_TOKEN: '   ',
    });

    expect(exitCode).toBe(1);
    expect(output).toContain('✘ META_APP_SECRET');
    expect(output).toContain('✘ META_PAGE_ACCESS_TOKEN');
    expect(output).toContain('Faltan variables requeridas o hay servicios con errores');
  });

  it('no falla si solo faltan variables opcionales', async () => {
    const { exitCode, output } = await run(omit(ENV, ['NGROK_DOMAIN', 'META_APP_ID', 'API_KEY']));

    expect(exitCode).toBe(0);
    expect(output).toContain('✘ NGROK_DOMAIN (opcional)');
    expect(output).toContain('✘ META_APP_ID (opcional)');
  });

  it('informa los servicios omitidos y los que fallan, sin exponer secretos', async () => {
    const { exitCode, output } = await run(ENV, [
      passing('MySQL'),
      { name: 'OpenAI', run: async () => ({ status: 'skipped', message: 'se omite' }) },
      {
        name: 'Messenger',
        run: async () => {
          throw new Error(`token rechazado: ${ENV.META_PAGE_ACCESS_TOKEN}`);
        },
      },
    ]);

    expect(exitCode).toBe(1);
    expect(output).toContain('– OpenAI: se omite');
    expect(output).toContain('✘ Messenger: token rechazado: [REDACTED]');
    expect(output).not.toContain(ENV.META_PAGE_ACCESS_TOKEN);
  });

  it('agrega el mensaje de Graph al error de un servicio', async () => {
    const error = Object.assign(new Error('La Graph API rechazó la solicitud'), {
      details: { graphMessage: 'Invalid OAuth access token' },
    });
    const { output } = await run(ENV, [
      {
        name: 'Messenger',
        run: async () => {
          throw error;
        },
      },
    ]);

    expect(output).toContain(
      '✘ Messenger: La Graph API rechazó la solicitud (Invalid OAuth access token)',
    );
  });

  it('termina con 1 sin consultar servicios si la configuración es inválida', async () => {
    let checked = false;
    const { exitCode, output } = await run({ ...ENV, META_GRAPH_API_VERSION: 'version-secreta' }, [
      {
        name: 'MySQL',
        run: async () => {
          checked = true;
          return { status: 'ok', message: '' };
        },
      },
    ]);

    expect(exitCode).toBe(1);
    expect(checked).toBe(false);
    expect(output).toContain('META_GRAPH_API_VERSION');
    expect(output).not.toContain('version-secreta');
  });
});
