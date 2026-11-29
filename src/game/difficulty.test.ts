import { describe, expect, test } from 'vitest';
import { DEFAULT_GAME_CONFIG } from '../shared/config.js';
import { enqueueGift, giftValue, levelForDiamonds, randomLevel, takeNextLevel } from './difficulty.js';
import { seededRng } from './rng.js';
import type { GiftEntry } from './types.js';

const tiers = DEFAULT_GAME_CONFIG.giftTiers;

describe('levelForDiamonds', () => {
  test.each([
    [1, 1],
    [4, 1],
    [5, 2],
    [29, 2],
    [30, 3],
    [99, 3],
    [100, 4],
    [30000, 4],
  ])('%i diamonds -> level %i', (diamonds, level) => {
    expect(levelForDiamonds(diamonds, tiers)).toBe(level);
  });

  test('returns null when below the lowest tier', () => {
    expect(levelForDiamonds(0, tiers)).toBeNull();
    expect(levelForDiamonds(3, [{ minDiamonds: 5, level: 2 }])).toBeNull();
  });
});

describe('giftValue', () => {
  test('combo mode multiplies by repeatCount, single mode does not', () => {
    expect(giftValue({ diamondCount: 1, repeatCount: 5 }, 'combo')).toBe(5);
    expect(giftValue({ diamondCount: 1, repeatCount: 5 }, 'single')).toBe(1);
  });
});

describe('randomLevel', () => {
  test('never returns a level whose weight is 0', () => {
    const rng = seededRng(7);
    for (let i = 0; i < 2000; i++) {
      expect(randomLevel([0, 1, 0, 1], rng)).not.toBe(1);
    }
  });

  test('follows the weight distribution', () => {
    const rng = seededRng(11);
    const counts = [0, 0, 0, 0];
    const n = 20000;
    for (let i = 0; i < n; i++) counts[randomLevel([4, 3, 2, 1], rng) - 1]! += 1;

    expect(counts[0]! / n).toBeCloseTo(0.4, 1);
    expect(counts[1]! / n).toBeCloseTo(0.3, 1);
    expect(counts[2]! / n).toBeCloseTo(0.2, 1);
    expect(counts[3]! / n).toBeCloseTo(0.1, 1);
  });
});

describe('gift queue', () => {
  const entry = (by: string, level: 1 | 2 | 3 | 4, roundsLeft = 3): GiftEntry => ({
    uniqueId: by,
    nickname: by,
    level,
    roundsLeft,
  });

  test('enqueueGift appends without mutating', () => {
    const queue: readonly GiftEntry[] = [entry('a', 2)];

    const result = enqueueGift(queue, entry('b', 4), 30);

    expect(result.accepted).toBe(true);
    expect(result.queue.map((e) => e.nickname)).toEqual(['a', 'b']);
    expect(queue).toHaveLength(1);
  });

  test('enqueueGift rejects when queue is full', () => {
    const result = enqueueGift([entry('a', 2)], entry('b', 4), 1);

    expect(result.accepted).toBe(false);
    expect(result.queue.map((e) => e.nickname)).toEqual(['a']);
  });

  test('takeNextLevel consumes gifts one by one, each for roundsLeft rounds (FIFO)', () => {
    let queue: readonly GiftEntry[] = [entry('a', 2, 2), entry('b', 4, 1)];
    const rng = seededRng(1);
    const taken: string[] = [];

    for (let i = 0; i < 3; i++) {
      const next = takeNextLevel(queue, [1, 1, 1, 1], rng);
      taken.push(`${next.source.kind === 'gift' ? next.source.nickname : 'random'}:${next.level}`);
      queue = next.queue;
    }

    expect(taken).toEqual(['a:2', 'a:2', 'b:4']);
    expect(queue).toEqual([]);
  });

  test('takeNextLevel falls back to random level when queue is empty', () => {
    const next = takeNextLevel([], [0, 0, 1, 0], seededRng(1));

    expect(next.level).toBe(3);
    expect(next.source).toEqual({ kind: 'random' });
  });
});
