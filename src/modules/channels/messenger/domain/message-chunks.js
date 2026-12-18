// Largo máximo del texto de un mensaje de la Send API.
export const MESSENGER_TEXT_LIMIT = 2000;

// De mayor a menor: párrafos, líneas y palabras.
const SEPARATORS = ['\n\n', '\n', ' '];

// Corta por caracteres sin partir los pares sustitutos de los emojis.
function splitByCharacters(text, limit) {
  const chunks = [];
  let current = '';
  for (const char of text) {
    if (current.length + char.length > limit) {
      chunks.push(current);
      current = '';
    }
    current += char;
  }
  if (current) chunks.push(current);
  return chunks;
}

// Agrupa las piezas de cada separador sin pasar el límite; una pieza más larga usa el siguiente.
function pack(text, separators, limit) {
  if (text.length <= limit) return [text];
  const [separator, ...finer] = separators;
  if (separator === undefined) return splitByCharacters(text, limit);

  const chunks = [];
  let current = null;
  for (const piece of text.split(separator)) {
    for (const part of pack(piece, finer, limit)) {
      const joined = current === null ? part : `${current}${separator}${part}`;
      if (joined.length <= limit) {
        current = joined;
      } else {
        chunks.push(current);
        current = part;
      }
    }
  }
  if (current !== null) chunks.push(current);
  return chunks;
}

// Divide un texto en mensajes de hasta `limit` caracteres; solo parte una palabra si no cabe sola.
export function splitMessage(text, limit = MESSENGER_TEXT_LIMIT) {
  return pack(text.trim(), SEPARATORS, limit)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}
