import { describe, expect, test } from 'vitest';
import { buildCefrIndex } from './cefr.js';

describe('buildCefrIndex', () => {
  test('maps B1..C2 to levels 1..4', () => {
    const index = buildCefrIndex([
      { headword: 'abandon', pos: 'verb', CEFR: 'B1' },
      { headword: 'genuine', pos: 'adjective', CEFR: 'B2' },
      { headword: 'candid', pos: 'adjective', CEFR: 'C1' },
      { headword: 'tacit', pos: 'adjective', CEFR: 'C2' },
    ]);

    expect([...index].map(([w, e]) => [w, e.level])).toEqual([
      ['abandon', 1],
      ['genuine', 2],
      ['candid', 3],
      ['tacit', 4],
    ]);
  });

  test('drops words that exist at A1/A2 in any part of speech', () => {
    const index = buildCefrIndex([
      { headword: 'book', pos: 'noun', CEFR: 'A1' },
      { headword: 'book', pos: 'verb', CEFR: 'B1' },
    ]);

    expect(index.has('book')).toBe(false);
  });

  test('keeps the lowest level and merges parts of speech at that level', () => {
    const index = buildCefrIndex([
      { headword: 'record', pos: 'verb', CEFR: 'B2' },
      { headword: 'record', pos: 'noun', CEFR: 'B1' },
      { headword: 'record', pos: 'adjective', CEFR: 'B1' },
    ]);

    expect(index.get('record')).toEqual({ level: 1, pos: ['noun', 'adjective'] });
  });

  test.each([
    ['multi word', 'ice cream'],
    ['abbreviation', 'a.m./A.M.'],
    ['too short', 'ox'],
    ['too long', 'internationalization'],
  ])('ignores %s', (_name, headword) => {
    expect(buildCefrIndex([{ headword, pos: 'noun', CEFR: 'B1' }]).size).toBe(0);
  });

  test('ignores function words', () => {
    expect(buildCefrIndex([{ headword: 'whereas', pos: 'conjunction', CEFR: 'B2' }]).size).toBe(0);
  });
});
