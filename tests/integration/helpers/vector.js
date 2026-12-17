import { inject } from 'vitest';
import { createQdrantClient } from '../../../src/shared/vector/qdrant.js';

export function testQdrantConfig() {
  return inject('qdrantConfig');
}

export function createTestQdrantClient() {
  return createQdrantClient(testQdrantConfig());
}

// Prefijo de colecciones exclusivo de la ejecución y del archivo de pruebas.
export function testCollectionPrefix(scope) {
  return `${testQdrantConfig().collectionPrefix}${scope}_`;
}

export async function deleteCollections(client, names) {
  for (const name of names) {
    if ((await client.collectionExists(name)).exists) await client.deleteCollection(name);
  }
}

function tokenize(text) {
  return (
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  );
}

// FNV-1a de 32 bits.
function hashToken(token) {
  let hash = 0x811c9dc5;
  for (const char of token) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

// Embedder determinista de bolsa de palabras: cada palabra suma 1 en la posición de su hash.
export function createHashedEmbedder({ dimensions = 128 } = {}) {
  function vectorFor(text) {
    const vector = new Array(dimensions).fill(0);
    for (const token of tokenize(text)) vector[hashToken(token) % dimensions] += 1;
    const norm = Math.hypot(...vector);
    return norm === 0 ? vector.map((_, i) => (i === 0 ? 1 : 0)) : vector.map((v) => v / norm);
  }

  return {
    model: 'hashed-bag-of-words',
    dimensions,
    async embed(texts) {
      return texts.map(vectorFor);
    },
  };
}
