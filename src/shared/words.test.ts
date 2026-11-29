import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { buildWordBank } from './words.js';

describe('buildWordBank', () => {
  test('groups words by level with id = en and default empty alt', () => {
    const bank = buildWordBank({ words: [{ en: 'brave', vi: 'dũng cảm', level: 2 }] });

    expect(bank[2]).toEqual([{ id: 'brave', en: 'brave', alt: [], vi: 'dũng cảm', level: 2 }]);
    expect(bank[1]).toEqual([]);
  });

  test.each([
    ['uppercase', { en: 'Brave', vi: 'x', level: 1 }],
    ['space', { en: 'ice cream', vi: 'x', level: 1 }],
    ['empty vi', { en: 'brave', vi: ' ', level: 1 }],
    ['level 5', { en: 'brave', vi: 'x', level: 5 }],
  ])('rejects invalid entry: %s', (_name, entry) => {
    expect(() => buildWordBank({ words: [entry] })).toThrow();
  });

  test('reports every problem: duplicates and alt with different length', () => {
    const build = () =>
      buildWordBank({
        words: [
          { en: 'hot', vi: 'nóng', level: 1, alt: ['warm'] },
          { en: 'hot', vi: 'nóng', level: 1 },
        ],
      });

    expect(build).toThrow(/Trùng từ "hot"/);
    expect(build).toThrow(/"warm" phải cùng độ dài/);
  });

  test('the bundled word file is valid and every level has words', () => {
    const file: unknown = JSON.parse(readFileSync(new URL('../data/words.json', import.meta.url), 'utf8'));

    const bank = buildWordBank(file);

    for (const level of [1, 2, 3, 4] as const) expect(bank[level].length).toBeGreaterThan(0);
  });
});
