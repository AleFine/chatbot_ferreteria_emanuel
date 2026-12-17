// Sin letras repetidas: "holaaa" → "hola", "ferretería" → "feretería".
function collapseRepeatedLetters(text) {
  return text.replace(/(\p{L})\1+/gu, '$1');
}

// Palabras que pueden acompañar a un saludo sin convertirlo en una consulta.
const GREETING_WORDS = new Set(
  [
    'hola',
    'ola',
    'holi',
    'holis',
    'alo',
    'hey',
    'hi',
    'hello',
    'saludos',
    'buenas',
    'buenos',
    'buen',
    'dia',
    'dias',
    'tarde',
    'tardes',
    'noche',
    'noches',
    'que',
    'tal',
    'como',
    'esta',
    'estas',
    'estan',
    'ferreteria',
    'emanuel',
    'amigo',
    'amiga',
    'senor',
    'senora',
    'senorita',
  ].map(collapseRepeatedLetters),
);

// Al menos una de estas debe aparecer para considerar el mensaje un saludo.
const CORE_GREETINGS = new Set(
  [
    'hola',
    'ola',
    'holi',
    'holis',
    'alo',
    'hey',
    'hi',
    'hello',
    'saludos',
    'buenas',
    'buenos',
    'buen',
  ].map(collapseRepeatedLetters),
);

// Minúsculas, sin tildes, sin signos ni emojis y sin letras repetidas ("Holaaa!!" → "hola").
function normalize(text) {
  const plain = text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return collapseRepeatedLetters(plain).trim();
}

// Indica si el mensaje es solo un saludo; un mensaje sin palabras (solo emojis o signos) también cuenta.
export function isGreetingOnly(text) {
  const words = normalize(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  return (
    words.every((word) => GREETING_WORDS.has(word)) &&
    words.some((word) => CORE_GREETINGS.has(word))
  );
}
