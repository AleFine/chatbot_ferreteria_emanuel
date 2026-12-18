import { GET_STARTED_PAYLOAD } from '../../src/modules/channels/messenger/domain/webhook-events.js';

// Propiedades del perfil de Messenger que administra el proyecto.
export const DESIRED_PROFILE = Object.freeze({
  get_started: { payload: GET_STARTED_PAYLOAD },
});

// Devuelve solo las propiedades que difieren del perfil actual.
export function planProfileChanges(current) {
  const changes = {};
  if (current.get_started?.payload !== GET_STARTED_PAYLOAD) {
    changes.get_started = DESIRED_PROFILE.get_started;
  }
  return changes;
}

/**
 * Configura el botón Empezar; es idempotente.
 * pageApi: { getMessengerProfile, setMessengerProfile }.
 */
export async function runMessengerSetup({ pageApi, write }) {
  const current = await pageApi.getMessengerProfile(Object.keys(DESIRED_PROFILE));
  const changes = planProfileChanges(current);
  if (Object.keys(changes).length > 0) await pageApi.setMessengerProfile(changes);

  const status = (key) => (key in changes ? 'configurado' : 'ya estaba configurado');
  write(`✔ Botón Empezar: ${status('get_started')} (payload ${GET_STARTED_PAYLOAD})`);
  return { changed: Object.keys(changes) };
}
