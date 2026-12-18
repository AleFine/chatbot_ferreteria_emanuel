import { describe, expect, it, vi } from 'vitest';
import {
  DESIRED_PROFILE,
  planProfileChanges,
  runMessengerSetup,
} from '../../../scripts/lib/messenger-setup.js';

function createFakePageApi(profile = {}) {
  return {
    getMessengerProfile: vi.fn(async () => profile),
    setMessengerProfile: vi.fn(async () => ({ result: 'success' })),
  };
}

describe('planProfileChanges', () => {
  it('pide el botón Empezar si el perfil está vacío', () => {
    expect(planProfileChanges({})).toEqual({ get_started: { payload: 'GET_STARTED' } });
  });

  it('no pide cambios si el perfil ya coincide', () => {
    expect(planProfileChanges(DESIRED_PROFILE)).toEqual({});
  });

  it('corrige un botón Empezar con otro payload', () => {
    expect(planProfileChanges({ get_started: { payload: 'OTRO' } })).toEqual(DESIRED_PROFILE);
  });
});

describe('runMessengerSetup', () => {
  it('configura el perfil e informa el resultado', async () => {
    const pageApi = createFakePageApi();
    const lines = [];

    const result = await runMessengerSetup({ pageApi, write: (line) => lines.push(line) });

    expect(pageApi.getMessengerProfile).toHaveBeenCalledWith(['get_started']);
    expect(pageApi.setMessengerProfile).toHaveBeenCalledWith(DESIRED_PROFILE);
    expect(result).toEqual({ changed: ['get_started'] });
    expect(lines).toEqual(['✔ Botón Empezar: configurado (payload GET_STARTED)']);
  });

  it('es idempotente: no escribe si el perfil ya está configurado', async () => {
    const pageApi = createFakePageApi(DESIRED_PROFILE);
    const lines = [];

    const result = await runMessengerSetup({ pageApi, write: (line) => lines.push(line) });

    expect(pageApi.setMessengerProfile).not.toHaveBeenCalled();
    expect(result).toEqual({ changed: [] });
    expect(lines).toEqual(['✔ Botón Empezar: ya estaba configurado (payload GET_STARTED)']);
  });
});
