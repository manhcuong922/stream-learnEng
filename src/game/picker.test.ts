import { describe, expect, test } from 'vitest';
import { pickWord } from './picker.js';
import { seededRng } from './rng.js';
import type { Level, Word, WordBank } from './types.js';

const w = (id: string, level: Level): Word => ({ id, en: id, alt: [], vi: id, level });

const bank: WordBank = {
  1: [w('a1', 1), w('a2', 1), w('a3', 1)],
  2: [w('b1', 2)],
  3: [],
  4: [w('d1', 4)],
};

describe('pickWord', () => {
  test('picks a word of the requested level', () => {
    expect(pickWord(bank, 1, [], seededRng(1)).level).toBe(1);
  });

  test('avoids recently used words while alternatives exist', () => {
    const rng = seededRng(3);
    for (let i = 0; i < 50; i++) {
      expect(pickWord(bank, 1, ['a1', 'a2'], rng).id).toBe('a3');
    }
  });

  test('reuses a recent word when every word of the level is recent', () => {
    expect(pickWord(bank, 2, ['b1'], seededRng(1)).id).toBe('b1');
  });

  test('falls back to the nearest level that has words', () => {
    expect(pickWord(bank, 3, [], seededRng(1)).level).toBe(4);
  });

  test('throws when the bank is completely empty', () => {
    expect(() => pickWord({ 1: [], 2: [], 3: [], 4: [] }, 1, [], seededRng(1))).toThrow(/empty/);
  });
});
