const REQUIRED_VARIABLES = [
  ['appSecret', 'META_APP_SECRET'],
  ['pageAccessToken', 'META_PAGE_ACCESS_TOKEN'],
  ['verifyToken', 'META_VERIFY_TOKEN'],
];

// Nombres de las variables de Messenger sin definir, en el orden de .env.example.
export function missingMessengerVariables(settings) {
  return REQUIRED_VARIABLES.filter(([key]) => !settings[key]).map(([, name]) => name);
}

// Recibir eventos exige verificar su firma y poder responder.
export function canReceiveEvents(settings) {
  return Boolean(settings.appSecret && settings.pageAccessToken);
}
