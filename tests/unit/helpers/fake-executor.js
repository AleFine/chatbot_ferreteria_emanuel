// Ejecutor falso compatible con query/execute de mysql2 que registra cada consulta.
export function createFakeExecutor(respond = () => []) {
  const calls = [];

  async function run(sql, params) {
    const normalizedSql = sql.replace(/\s+/g, ' ').trim();
    calls.push({ sql: normalizedSql, params });
    return [await respond(normalizedSql, params)];
  }

  return { calls, query: run, execute: run };
}
