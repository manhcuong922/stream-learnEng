import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { seededRng } from '../game/rng.js';
import type { ChatComment, GiftReceived } from '../game/types.js';
import { Bot, DEFAULT_BOT_SETTINGS, parseBotSettings } from './bot.js';

function setup(answers: readonly string[] | null = ['hot']) {
  const comments: ChatComment[] = [];
  const gifts: GiftReceived[] = [];
  const statuses: unknown[] = [];
  const bot = new Bot({
    target: { pushComment: (c) => comments.push(c), pushGift: (g) => gifts.push(g), currentAnswers: () => answers },
    rng: seededRng(5),
    now: () => Date.now(),
    onStatus: (s) => statuses.push(s),
  });
  return { bot, comments, gifts, statuses };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('parseBotSettings', () => {
  test('fills defaults and rejects out-of-range values', () => {
    expect(parseBotSettings({ enabled: true })).toEqual({ ...DEFAULT_BOT_SETTINGS, enabled: true });
    expect(() => parseBotSettings({ commentsPerSecond: 0 })).toThrow();
    expect(() => parseBotSettings({ correctRatio: 2 })).toThrow();
    expect(() => parseBotSettings({ giftsPerMinute: -1 })).toThrow();
  });
});

describe('Bot', () => {
  test('is disabled by default and produces nothing', () => {
    const { comments, gifts } = setup();

    vi.advanceTimersByTime(10_000);

    expect(comments).toHaveLength(0);
    expect(gifts).toHaveLength(0);
  });

  test('sends comments at the configured rate', () => {
    const { bot, comments } = setup();
    const controller = new AbortController();

    bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 5, giftsPerMinute: 0 }), controller.signal);
    vi.advanceTimersByTime(2000);

    expect(comments).toHaveLength(10);
    expect(new Set(comments.map((c) => c.msgId)).size).toBe(10);
    expect(comments.every((c) => c.uniqueId.startsWith('bot:'))).toBe(true);
    controller.abort();
  });

  test('correctRatio 1 → every comment contains the answer; 0 → none does', () => {
    const controller = new AbortController();
    const all = setup();
    all.bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 10, correctRatio: 1, giftsPerMinute: 0 }), controller.signal);
    vi.advanceTimersByTime(1000);
    expect(all.comments.every((c) => c.text.toLowerCase().includes('hot'))).toBe(true);

    const none = setup();
    none.bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 10, correctRatio: 0, giftsPerMinute: 0 }), controller.signal);
    vi.advanceTimersByTime(1000);
    expect(none.comments.some((c) => /\bhot\b/i.test(c.text))).toBe(false);
    controller.abort();
  });

  test('sends only wrong guesses when no question is open', () => {
    const { bot, comments } = setup(null);
    const controller = new AbortController();

    bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 10, correctRatio: 1, giftsPerMinute: 0 }), controller.signal);
    vi.advanceTimersByTime(1000);

    expect(comments.length).toBe(10);
    controller.abort();
  });

  test('sends gifts at the configured rate with valid diamond values', () => {
    const { bot, gifts } = setup();
    const controller = new AbortController();

    bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 1, giftsPerMinute: 6 }), controller.signal);
    vi.advanceTimersByTime(60_000);

    expect(gifts).toHaveLength(6);
    expect(gifts.every((g) => [1, 5, 30, 100].includes(g.diamondCount))).toBe(true);
    controller.abort();
  });

  test('reconfigure replaces timers; disable or abort clears them all', () => {
    const { bot, statuses } = setup();
    const controller = new AbortController();

    bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 5, giftsPerMinute: 10 }), controller.signal);
    bot.configure(parseBotSettings({ enabled: true, commentsPerSecond: 1, giftsPerMinute: 0 }), controller.signal);
    expect(vi.getTimerCount()).toBe(1);

    bot.configure(parseBotSettings({ enabled: false }), controller.signal);
    expect(vi.getTimerCount()).toBe(0);

    bot.configure(parseBotSettings({ enabled: true }), controller.signal);
    controller.abort();
    expect(vi.getTimerCount()).toBe(0);
    expect(bot.settings().enabled).toBe(false);
    expect(statuses.length).toBeGreaterThanOrEqual(4);
  });
});
