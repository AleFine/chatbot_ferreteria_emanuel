import { describe, expect, it } from 'vitest';
import { createKeyedQueue } from '../../../../src/shared/concurrency/keyed-queue.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('createKeyedQueue', () => {
  it('ejecuta en orden las tareas de una misma clave, sin solaparlas', async () => {
    const queue = createKeyedQueue();
    const events = [];
    const first = deferred();

    const a = queue.run('messenger:1', async () => {
      events.push('inicio A');
      await first.promise;
      events.push('fin A');
      return 'A';
    });
    const b = queue.run('messenger:1', async () => {
      events.push('inicio B');
      return 'B';
    });

    await tick();
    expect(events).toEqual(['inicio A']);

    first.resolve();
    await expect(Promise.all([a, b])).resolves.toEqual(['A', 'B']);
    expect(events).toEqual(['inicio A', 'fin A', 'inicio B']);
  });

  it('ejecuta en paralelo las tareas de claves distintas', async () => {
    const queue = createKeyedQueue();
    const blocker = deferred();
    const started = [];

    const slow = queue.run('messenger:1', async () => {
      started.push('cliente 1');
      await blocker.promise;
    });
    const fast = queue.run('messenger:2', async () => {
      started.push('cliente 2');
      return 'listo';
    });

    await expect(fast).resolves.toBe('listo');
    expect(started).toEqual(['cliente 1', 'cliente 2']);
    blocker.resolve();
    await slow;
  });

  it('una tarea que falla rechaza solo su promesa y no bloquea la siguiente', async () => {
    const queue = createKeyedQueue();

    const failing = queue.run('cli:x', async () => {
      throw new Error('fallo');
    });
    const next = queue.run('cli:x', async () => 'siguiente');

    await expect(failing).rejects.toThrow('fallo');
    await expect(next).resolves.toBe('siguiente');
  });

  it('libera la clave cuando su cola se vacía', async () => {
    const queue = createKeyedQueue();

    await queue.run('cli:x', async () => 'ok');
    await tick();

    expect(queue.size).toBe(0);
  });
});
