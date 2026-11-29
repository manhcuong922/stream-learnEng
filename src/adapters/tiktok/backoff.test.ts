import { describe, expect, test } from 'vitest';
import { backoffDelay } from './backoff.js';

describe('backoffDelay', () => {
  test('doubles from 1s and caps at 60s', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map((n) => backoffDelay(n))).toEqual([
      1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000,
    ]);
  });
});
