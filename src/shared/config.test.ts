import { describe, expect, test } from 'vitest';
import { DEFAULT_GAME_CONFIG, mergeGameConfig, parseGameConfig } from './config.js';

describe('parseGameConfig', () => {
  test('returns defaults from plan when input is empty', () => {
    const config = parseGameConfig({});

    expect(config).toEqual(DEFAULT_GAME_CONFIG);
    expect(config.roundSeconds).toBe(15);
    expect(config.pointsByRank).toEqual([3, 2, 1]);
    expect(config.randomLevelWeights).toEqual([4, 3, 2, 1]);
    expect(config.answerMaxTokens).toBe(2);
    expect(config.maxRevealRatio).toBe(0.6);
  });

  test('keeps provided values and fills the rest with defaults', () => {
    const config = parseGameConfig({ roundSeconds: 20, pointsByRank: [5] });

    expect(config.roundSeconds).toBe(20);
    expect(config.pointsByRank).toEqual([5]);
    expect(config.resultSeconds).toBe(DEFAULT_GAME_CONFIG.resultSeconds);
  });

  test.each([
    ['roundSeconds = 0', { roundSeconds: 0 }],
    ['roundSeconds not integer', { roundSeconds: 1.5 }],
    ['pointsByRank empty', { pointsByRank: [] }],
    ['pointsByRank negative', { pointsByRank: [3, -1] }],
    ['roundsPerSeason = 0', { roundsPerSeason: 0 }],
    ['answerMaxTokens = 0', { answerMaxTokens: 0 }],
    ['maxRevealRatio > 1', { maxRevealRatio: 1.5 }],
    ['maxRevealRatio < 0', { maxRevealRatio: -0.1 }],
    ['answerMatch unknown', { answerMatch: 'fuzzy' }],
    ['giftTiers empty', { giftTiers: [] }],
    ['giftTiers not increasing', { giftTiers: [{ minDiamonds: 10, level: 1 }, { minDiamonds: 5, level: 2 }] }],
    ['giftTiers level 5', { giftTiers: [{ minDiamonds: 1, level: 5 }] }],
    ['randomLevelWeights wrong length', { randomLevelWeights: [1, 1, 1] }],
    ['randomLevelWeights all zero', { randomLevelWeights: [0, 0, 0, 0] }],
    ['giftRoundsPerGift = 0', { giftRoundsPerGift: 0 }],
    ['giftQueueMax = 0', { giftQueueMax: 0 }],
    ['unknown key', { roundSecond: 10 }],
  ])('rejects invalid config: %s', (_name, input) => {
    expect(() => parseGameConfig(input)).toThrow();
  });
});

describe('mergeGameConfig', () => {
  test('applies a partial patch on top of the current config', () => {
    const current = parseGameConfig({ roundSeconds: 20 });

    const next = mergeGameConfig(current, { pointsByRank: [10, 5] });

    expect(next.roundSeconds).toBe(20);
    expect(next.pointsByRank).toEqual([10, 5]);
    expect(current.pointsByRank).toEqual([3, 2, 1]);
  });

  test('throws and leaves current config untouched when patch is invalid', () => {
    const current = parseGameConfig({});

    expect(() => mergeGameConfig(current, { roundSeconds: -1 })).toThrow();
    expect(current.roundSeconds).toBe(15);
  });
});
