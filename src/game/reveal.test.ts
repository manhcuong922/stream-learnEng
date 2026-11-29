import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { buildRevealPlan, revealedIndexes } from './reveal.js';
import { seededRng } from './rng.js';

describe('buildRevealPlan', () => {
  test('reveals len - minHidden letters spread evenly across the round', () => {
    const plan = buildRevealPlan({ length: 3, shownAt: 1000, durationMs: 15000, minHidden: 1, rng: seededRng(1) });

    expect(plan).toHaveLength(2);
    expect(plan.map((s) => s.at)).toEqual([6000, 11000]);
  });

  test('never reveals anything before shownAt nor at/after the deadline', () => {
    const plan = buildRevealPlan({ length: 8, shownAt: 0, durationMs: 15000, minHidden: 1, rng: seededRng(2) });

    for (const step of plan) {
      expect(step.at).toBeGreaterThan(0);
      expect(step.at).toBeLessThan(15000);
    }
  });

  test('maxRevealRatio caps how many letters long words reveal', () => {
    const plan = buildRevealPlan({ length: 10, shownAt: 0, durationMs: 15000, minHidden: 1, maxRatio: 0.6, rng: seededRng(1) });

    expect(plan).toHaveLength(6);
  });

  test('the stricter of minHidden and maxRevealRatio wins', () => {
    expect(buildRevealPlan({ length: 3, shownAt: 0, durationMs: 15000, minHidden: 1, maxRatio: 0.9, rng: seededRng(1) })).toHaveLength(2);
    expect(buildRevealPlan({ length: 3, shownAt: 0, durationMs: 15000, minHidden: 0, maxRatio: 0.5, rng: seededRng(1) })).toHaveLength(1);
    expect(buildRevealPlan({ length: 5, shownAt: 0, durationMs: 15000, minHidden: 1, maxRatio: 0, rng: seededRng(1) })).toEqual([]);
  });

  test('returns empty plan when minHidden >= length', () => {
    expect(buildRevealPlan({ length: 3, shownAt: 0, durationMs: 15000, minHidden: 3, rng: seededRng(3) })).toEqual([]);
  });

  test('is deterministic for the same seed', () => {
    const a = buildRevealPlan({ length: 7, shownAt: 0, durationMs: 15000, minHidden: 1, rng: seededRng(42) });
    const b = buildRevealPlan({ length: 7, shownAt: 0, durationMs: 15000, minHidden: 1, rng: seededRng(42) });

    expect(a).toEqual(b);
  });

  test('property: indexes are unique, in range, and at least minHidden stay hidden', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 15 }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer(),
        (length, minHidden, seed) => {
          const plan = buildRevealPlan({ length, shownAt: 0, durationMs: 15000, minHidden, maxRatio: 0.6, rng: seededRng(seed) });
          const indexes = plan.map((s) => s.index);

          expect(new Set(indexes).size).toBe(indexes.length);
          expect(indexes.every((i) => i >= 0 && i < length)).toBe(true);
          expect(length - indexes.length).toBeGreaterThanOrEqual(Math.min(minHidden, length));
          expect(indexes.length).toBeLessThanOrEqual(Math.floor(length * 0.6));
        },
      ),
    );
  });
});

describe('revealedIndexes', () => {
  const plan = [
    { at: 5000, index: 2 },
    { at: 10000, index: 0 },
  ];

  test('returns only steps whose time has come', () => {
    expect(revealedIndexes(plan, 4999)).toEqual([]);
    expect(revealedIndexes(plan, 5000)).toEqual([2]);
    expect(revealedIndexes(plan, 20000)).toEqual([2, 0]);
  });
});
