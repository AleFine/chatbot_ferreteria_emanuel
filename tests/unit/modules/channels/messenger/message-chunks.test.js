import { describe, expect, it } from 'vitest';
import {
  MESSENGER_TEXT_LIMIT,
  splitMessage,
} from '../../../../../src/modules/channels/messenger/domain/message-chunks.js';

const words = (count, word = 'tornillo') => Array.from({ length: count }, () => word).join(' ');

describe('splitMessage', () => {
  it('usa 2000 caracteres como límite por defecto', () => {
    expect(MESSENGER_TEXT_LIMIT).toBe(2000);
  });

  it('devuelve el texto completo si cabe en un mensaje', () => {
    const text = 'a'.repeat(2000);

    expect(splitMessage(text)).toEqual([text]);
  });

  it('devuelve una lista vacía para un texto en blanco', () => {
    expect(splitMessage('  \n ')).toEqual([]);
  });

  it('agrupa párrafos completos sin pasar el límite', () => {
    const paragraph = 'p'.repeat(900);
    const text = [paragraph, paragraph, paragraph].join('\n\n');

    expect(splitMessage(text)).toEqual([`${paragraph}\n\n${paragraph}`, paragraph]);
  });

  it('divide por líneas un párrafo que no cabe solo', () => {
    const line = 'l'.repeat(700);
    const text = [line, line, line].join('\n');

    expect(splitMessage(text)).toEqual([`${line}\n${line}`, line]);
  });

  it('divide por palabras una línea larga sin cortar ninguna', () => {
    const text = words(500);

    const chunks = splitMessage(text);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 2000)).toBe(true);
    expect(chunks.join(' ')).toBe(text);
    expect(chunks.flatMap((chunk) => chunk.split(' ')).every((word) => word === 'tornillo')).toBe(
      true,
    );
  });

  it('solo corta una palabra cuando por sí sola supera el límite', () => {
    const longWord = 'x'.repeat(2500);

    expect(splitMessage(`inicio ${longWord} fin`)).toEqual([
      'inicio',
      'x'.repeat(2000),
      `${'x'.repeat(500)} fin`,
    ]);
  });

  it('no parte los emojis al cortar por caracteres', () => {
    const text = '🔨'.repeat(1500);

    const chunks = splitMessage(text);

    expect(chunks.every((chunk) => chunk.length <= 2000)).toBe(true);
    expect(chunks.join('')).toBe(text);
    expect(chunks.every((chunk) => !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(chunk))).toBe(true);
  });

  it('respeta un límite personalizado', () => {
    expect(splitMessage('uno dos tres cuatro', 8)).toEqual(['uno dos', 'tres', 'cuatro']);
  });
});
