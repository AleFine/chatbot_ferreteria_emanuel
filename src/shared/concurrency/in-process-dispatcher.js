/**
 * Puerto EventDispatcher: dispatch(task, context) ejecuta trabajo en segundo plano y drain() espera
 * el que sigue en curso. Esta implementación corre dentro del proceso; es reemplazable por una cola.
 */
export function createInProcessDispatcher({ logger }) {
  const pending = new Set();

  // Registra el error de la tarea sin dejar que escape como unhandledRejection.
  function reportFailure(err, context) {
    try {
      logger.error({ err, ...context }, 'Falló una tarea en segundo plano');
    } catch {
      // Un fallo del logger no debe interrumpir el proceso.
    }
  }

  // Las tareas se inician en orden de llegada, en un microtask posterior a la llamada.
  function dispatch(task, context = {}) {
    const run = Promise.resolve()
      .then(task)
      .catch((err) => reportFailure(err, context))
      .finally(() => pending.delete(run));
    pending.add(run);
  }

  // Espera las tareas en curso, incluidas las que se encolen mientras tanto, hasta timeoutMs.
  async function drain({ timeoutMs }) {
    const deadline = Date.now() + timeoutMs;
    while (pending.size > 0) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) break;
      let timer;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(resolve, remainingMs);
      });
      await Promise.race([Promise.all(pending), timeout]);
      clearTimeout(timer);
    }
    return { drained: pending.size === 0, pending: pending.size };
  }

  return {
    dispatch,
    drain,
    get size() {
      return pending.size;
    },
  };
}
