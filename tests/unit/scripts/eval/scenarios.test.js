import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATEGORY_LABELS } from '../../../../scripts/lib/eval/report.js';
import { createAssistantToolRegistry } from '../../../../src/modules/assistant/tools/index.js';
import { getStoreStatus } from '../../../../src/modules/assistant/domain/store-schedule.js';
import { DEFAULT_AT, SCENARIOS } from '../../../eval/scenarios.js';

const SEEDS_FILE = path.resolve(
  import.meta.dirname,
  '../../../../database/seeds/0001_products.sql',
);

const toolNames = createAssistantToolRegistry({}).definitions.map((definition) => definition.name);

function referencedTools({ tools = [], forbiddenTools = [], args = [] } = {}) {
  return [...tools, ...forbiddenTools, ...args.map((check) => check.tool)];
}

describe('escenarios de la evaluación', () => {
  it('tienen ids únicos en kebab-case, título y categoría conocida', () => {
    const ids = SCENARIOS.map((scenario) => scenario.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const scenario of SCENARIOS) {
      expect(scenario.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(scenario.title).toBeTruthy();
      expect(Object.keys(CATEGORY_LABELS)).toContain(scenario.category);
      expect(scenario.turns.length).toBeGreaterThan(0);
    }
  });

  it('solo nombran herramientas registradas', () => {
    const referenced = SCENARIOS.flatMap((scenario) =>
      scenario.turns.flatMap((turn) => referencedTools(turn.expect)),
    );

    expect(referenced.filter((name) => !toolNames.includes(name))).toEqual([]);
  });

  it('usan SKUs del catálogo inicial en los efectos', async () => {
    const seeds = await readFile(SEEDS_FILE, 'utf8');
    const skus = SCENARIOS.flatMap(({ effects = {} }) => [
      ...Object.keys(effects.stock ?? {}),
      ...(effects.orders?.items ?? []).map((item) => item.sku),
    ]);

    expect(skus.length).toBeGreaterThan(0);
    for (const sku of skus) expect(seeds).toContain(`'${sku}'`);
  });

  it('simulan por defecto la tienda abierta y al menos un escenario con la tienda cerrada', () => {
    const instants = SCENARIOS.flatMap((scenario) => [
      scenario.at ?? DEFAULT_AT,
      ...scenario.turns.filter((turn) => turn.at).map((turn) => turn.at),
    ]);

    expect(getStoreStatus(new Date(DEFAULT_AT)).isOpen).toBe(true);
    expect(instants.some((instant) => !getStoreStatus(new Date(instant)).isOpen)).toBe(true);
  });
});
