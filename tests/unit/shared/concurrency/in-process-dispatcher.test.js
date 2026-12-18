import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInProcessDispatcher } from '../../../../src/shared/concurrency/in-process-dispatcher.js';
import { createFakeLogger } from '../../helpers/fake-logger.js';

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createInProcessDispatcher', () => {
  it('ejecuta las tareas fuera de la llamada y en orden de llegada', async () => {
    const dispatcher = createInProcessDispatcher({ logger: createFakeLogger() });
    const order = [];

    dispatcher.dispatch(() => order.push('a'));
    dispatcher.dispatch(() => order.push('b'));
    order.push('después de despachar');
    await dispatcher.drain({ timeoutMs: 100 });

    expect(order).toEqual(['después de despachar', 'a', 'b']);
  });

  it('registra el error de una tarea con su contexto y sigue con las demás', async () => {
    const logger = createFakeLogger();
    const dispatcher = createInProcessDispatcher({ logger });
    const failure = new Error('falló la tarea');
    const completed = vi.fn();

    dispatcher.dispatch(
      async () => {
        throw failure;
      },
      { mid: 'm_1' },
    );
    dispatcher.dispatch(() => {
      throw new Error('error síncrono');
    });
    dispatcher.dispatch(completed);
    await dispatcher.drain({ timeoutMs: 100 });

    expect(completed).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, mid: 'm_1' },
      'Falló una tarea en segundo plano',
    );
  });

  it('no produce unhandledRejection aunque el logger falle', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const logger = {
      ...createFakeLogger(),
      error: () => {
        throw new Error('logger roto');
      },
    };
    const dispatcher = createInProcessDispatcher({ logger });

    dispatcher.dispatch(async () => {
      throw new Error('falló la tarea');
    });
    await dispatcher.drain({ timeoutMs: 100 });
    await new Promise((resolve) => setImmediate(resolve));
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    expect(dispatcher.size).toBe(0);
  });

  it('cuenta las tareas en curso', async () => {
    const dispatcher = createInProcessDispatcher({ logger: createFakeLogger() });
    const gate = deferred();

    dispatcher.dispatch(() => gate.promise);
    dispatcher.dispatch(() => gate.promise);

    expect(dispatcher.size).toBe(2);
    gate.resolve();
    await dispatcher.drain({ timeoutMs: 100 });
    expect(dispatcher.size).toBe(0);
  });

  it('al apagar espera las tareas en curso, también las encoladas mientras espera', async () => {
    const dispatcher = createInProcessDispatcher({ logger: createFakeLogger() });
    const first = deferred();
    const finished = [];

    dispatcher.dispatch(async () => {
      await first.promise;
      finished.push('primera');
      dispatcher.dispatch(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        finished.push('segunda');
      });
    });
    const draining = dispatcher.drain({ timeoutMs: 1000 });
    first.resolve();

    await expect(draining).resolves.toEqual({ drained: true, pending: 0 });
    expect(finished).toEqual(['primera', 'segunda']);
  });

  it('deja de esperar al cumplirse el tiempo máximo e informa las pendientes', async () => {
    vi.useFakeTimers();
    const dispatcher = createInProcessDispatcher({ logger: createFakeLogger() });
    dispatcher.dispatch(() => new Promise(() => {}));

    const draining = dispatcher.drain({ timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(500);

    await expect(draining).resolves.toEqual({ drained: false, pending: 1 });
  });

  it('responde de inmediato si no hay tareas', async () => {
    const dispatcher = createInProcessDispatcher({ logger: createFakeLogger() });

    await expect(dispatcher.drain({ timeoutMs: 0 })).resolves.toEqual({
      drained: true,
      pending: 0,
    });
  });
});
