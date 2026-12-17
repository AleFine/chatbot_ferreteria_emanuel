import { Router } from 'express';

const DEFAULT_TIMEOUT_MS = 2000;

function withTimeout(task, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Tiempo de espera agotado tras ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  return Promise.race([Promise.resolve().then(task), timeout]).finally(() => clearTimeout(timer));
}

// Ejecuta un chequeo y devuelve su estado como 'up' o 'down'.
async function runCheck({ name, check }, timeoutMs, log) {
  try {
    await withTimeout(check, timeoutMs);
    return [name, 'up'];
  } catch (err) {
    log?.warn({ err, check: name }, 'Chequeo de disponibilidad fallido');
    return [name, 'down'];
  }
}

export function createHealthRouter({ checks = [], timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json({ status: 'ok', uptime: Math.floor(process.uptime()) });
  });

  router.get('/ready', async (req, res) => {
    const results = await Promise.all(checks.map((entry) => runCheck(entry, timeoutMs, req.log)));
    const ready = results.every(([, state]) => state === 'up');

    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not_ready',
      checks: Object.fromEntries(results),
    });
  });

  return router;
}
