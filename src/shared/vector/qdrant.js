import { QdrantClient } from '@qdrant/js-client-rest';

const REQUEST_TIMEOUT_MS = 10_000;

export function createQdrantClient({ url, apiKey }) {
  return new QdrantClient({
    url,
    apiKey,
    timeout: REQUEST_TIMEOUT_MS,
    // Evita la petición de versión al construir; la compatibilidad se fija con la imagen del servidor.
    checkCompatibility: false,
  });
}

// Usa un endpoint autenticado para validar también la API key.
export async function pingQdrant(client) {
  await client.getCollections();
}
