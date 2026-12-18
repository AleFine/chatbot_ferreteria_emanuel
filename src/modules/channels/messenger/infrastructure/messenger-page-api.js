// Consultas sobre la página y su perfil de Messenger, usadas por los scripts de configuración.
export function createMessengerPageApi({ graphApi }) {
  // Apps suscritas a los webhooks de la página dueña del token: [{ id, name, subscribed_fields }].
  async function listSubscribedApps() {
    const { data = [] } = await graphApi.get('/me/subscribed_apps');
    return data;
  }

  async function getMessengerProfile(fields) {
    const { data = [] } = await graphApi.get('/me/messenger_profile', { fields: fields.join(',') });
    return data[0] ?? {};
  }

  // Sobrescribe solo las propiedades enviadas.
  function setMessengerProfile(profile) {
    return graphApi.post('/me/messenger_profile', profile);
  }

  return { listSubscribedApps, getMessengerProfile, setMessengerProfile };
}

// Describe un token con debug_token; graphApi debe autenticarse con el token de app.
export function createTokenInspector({ graphApi }) {
  return async function inspectToken(inputToken) {
    const { data = {} } = await graphApi.get('/debug_token', { input_token: inputToken });
    return {
      type: data.type ?? null,
      isValid: data.is_valid === true,
      pageId: data.profile_id ?? null,
      scopes: data.scopes ?? [],
    };
  };
}
