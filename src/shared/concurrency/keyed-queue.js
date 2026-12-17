const ignore = () => {};

// Ejecuta las tareas de una misma clave una tras otra; las de claves distintas corren en paralelo.
export function createKeyedQueue() {
  const tails = new Map();

  function run(key, task) {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(() => task());
    // La cola sigue aunque la tarea falle; el error solo lo recibe quien la encoló.
    const tail = result.then(ignore, ignore);
    tails.set(key, tail);
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  }

  return {
    run,
    get size() {
      return tails.size;
    },
  };
}
