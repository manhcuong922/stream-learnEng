import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { isCorrect, tokenize } from './answer.js';

describe('tokenize', () => {
  test.each([
    ['HOT', ['hot']],
    ['  hot  ', ['hot']],
    ['hot!!!', ['hot']],
    ['hot 🔥🔥', ['hot']],
    ['Hột', ['hot']],
    ['hot nha', ['hot', 'nha']],
    ['đúng', ['ung']],
    ['🔥', []],
    ['', []],
  ])('tokenize(%j) = %j', (input, expected) => {
    expect(tokenize(input)).toEqual(expected);
  });
});

describe('isCorrect', () => {
  const word = { en: 'hot', alt: ['warm'] } as const;

  test('accepts the main answer regardless of case and punctuation', () => {
    expect(isCorrect('HOT!', word, { answerMatch: 'token', answerMaxTokens: 2 })).toBe(true);
  });

  test('accepts an alternative answer', () => {
    expect(isCorrect('warm', word, { answerMatch: 'token', answerMaxTokens: 2 })).toBe(true);
  });

  test('token mode accepts answer inside a short comment', () => {
    expect(isCorrect('hot nha', word, { answerMatch: 'token', answerMaxTokens: 2 })).toBe(true);
  });

  test('exact mode rejects answer inside a longer comment', () => {
    expect(isCorrect('hot nha', word, { answerMatch: 'exact', answerMaxTokens: 2 })).toBe(false);
    expect(isCorrect(' Hot ', word, { answerMatch: 'exact', answerMaxTokens: 2 })).toBe(true);
  });

  test('rejects comments longer than answerMaxTokens (anti brute-force)', () => {
    expect(isCorrect('cold hot warm', word, { answerMatch: 'token', answerMaxTokens: 2 })).toBe(false);
    expect(isCorrect('cold hot warm', word, { answerMatch: 'token', answerMaxTokens: 3 })).toBe(true);
  });

  test('rejects wrong answers, partial words and spaced letters', () => {
    const opts = { answerMatch: 'token', answerMaxTokens: 2 } as const;
    expect(isCorrect('cold', word, opts)).toBe(false);
    expect(isCorrect('ho', word, opts)).toBe(false);
    expect(isCorrect('hotter', word, opts)).toBe(false);
    expect(isCorrect('h o t', word, opts)).toBe(false);
    expect(isCorrect('', word, opts)).toBe(false);
  });

  test('property: a comment that is exactly the answer is always correct', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{3,12}$/), (answer) => {
        expect(isCorrect(answer, { en: answer, alt: [] }, { answerMatch: 'exact', answerMaxTokens: 1 })).toBe(true);
      }),
    );
  });
});
