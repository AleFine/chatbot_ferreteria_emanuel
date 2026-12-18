import { spawn } from 'node:child_process';
import { loadConfig } from '../src/config/env.js';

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

const domain = config?.tunnel.ngrokDomain;

if (config && !domain) {
  fail(
    'Falta NGROK_DOMAIN en .env.\n' +
      'Copia tu dominio dev estático desde https://dashboard.ngrok.com/domains ' +
      '(por ejemplo mi-app.ngrok-free.dev, sin https://).',
  );
} else if (config) {
  process.stdout.write(
    `Túnel https://${domain} → http://localhost:${config.port}\n` +
      `Webhook de Messenger: https://${domain}/webhooks/messenger\n\n`,
  );

  const ngrok = spawn('ngrok', ['http', String(config.port), '--url', `https://${domain}`], {
    stdio: 'inherit',
  });

  ngrok.on('error', (err) => {
    fail(
      err.code === 'ENOENT'
        ? 'No se encontró el comando ngrok: instálalo desde https://ngrok.com/download ' +
            'y registra tu authtoken con ngrok config add-authtoken <token>'
        : `No se pudo iniciar ngrok: ${err.message}`,
    );
  });
  ngrok.on('exit', (code) => {
    process.exitCode = code ?? 0;
  });

  // ngrok recibe la señal y cierra el túnel; este proceso termina cuando ngrok sale.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => ngrok.kill(signal));
  }
}
