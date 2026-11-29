import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { GameSnapshot } from '../game/reducer.js';
import { seededRng } from '../game/rng.js';
import type { ChatComment, WordBank } from '../game/types.js';
import { parseGameConfig, type GameConfig } from '../shared/config.js';
import type { LiveEvent, ServerMessage } from '../shared/protocol.js';
import { GameRunner } from './runner.js';

const words: WordBank = {
  1: [{ id: 'hot', en: 'hot', alt: [], vi: 'nóng', level: 1 }],
  2: [],
  3: [],
  4: [{ id: 'elephant', en: 'elephant', alt: [], vi: 'con voi', level: 4 }],
};
// start lúc t=0: countdown →2000 | revealing →12000 | result →15000 | intermission →16000
const config = parseGameConfig({
  roundSeconds: 10,
  countdownSeconds: 2,
  resultSeconds: 3,
  intermissionSeconds: 1,
  randomLevelWeights: [1, 0, 0, 0],
  maxRevealRatio: 1,
});

let msgId = 0;
const comment = (uniqueId: string, text: string, createTime?: number): ChatComment => ({
  msgId: `m${++msgId}`,
  uniqueId,
  nickname: uniqueId,
  text,
  receivedAt: Date.now(),
  createTime: createTime ?? Date.now(),
});

function setup(cfg: GameConfig = config, snapshot?: GameSnapshot) {
  const messages: ServerMessage[] = [];
  const persisted: GameSnapshot[] = [];
  const savedConfigs: GameConfig[] = [];
  const runner = new GameRunner({
    config: cfg,
    words,
    ...(snapshot ? { snapshot } : {}),
    rng: seededRng(1),
    now: () => Date.now(),
    onPersist: (s) => persisted.push(s),
    onConfigSaved: (c) => savedConfigs.push(c),
  });
  runner.subscribe((m) => messages.push(m));
  const controller = new AbortController();
  const events = () => messages.flatMap((m) => (m.type === 'event' ? [m.event] : []));
  const lastState = () => [...messages].reverse().find((m) => m.type === 'snapshot');
  return { runner, messages, persisted, savedConfigs, controller, events, lastState };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('GameRunner', () => {
  test('start broadcasts a countdown snapshot and advances phases on its own timers', async () => {
    const { runner, controller, lastState } = setup();

    runner.start(controller.signal);
    expect(lastState()).toMatchObject({ type: 'snapshot', state: { phase: 'countdown', phaseEndsAt: 2000 } });

    await vi.advanceTimersByTimeAsync(2000);
    expect(lastState()).toMatchObject({ state: { phase: 'revealing', round: { prompt: 'nóng' } } });

    await vi.advanceTimersByTimeAsync(10000);
    expect(lastState()).toMatchObject({ state: { phase: 'result', round: { answer: 'hot' } } });
    controller.abort();
  });

  test('emits letter events at reveal times', async () => {
    const { runner, controller, events } = setup();
    runner.start(controller.signal);

    await vi.advanceTimersByTimeAsync(5333);
    expect(events().filter((e) => e.kind === 'letter')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3334);
    expect(events().filter((e) => e.kind === 'letter')).toHaveLength(2);
    controller.abort();
  });

  test('a correct comment is broadcast right away (same turn), followed by a fresh snapshot', async () => {
    const { runner, controller, messages, lastState } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);
    const before = messages.length;

    runner.pushComment(comment('lan', 'hot'));
    await flush();

    const fresh = messages.slice(before);
    expect(fresh.map((m) => m.type)).toEqual(['event', 'snapshot']);
    expect(fresh[0]).toMatchObject({ event: { kind: 'correct', nickname: 'lan', rank: 1, points: 3, elapsedMs: 1000 } });
    expect(lastState()).toMatchObject({ state: { leaderboard: [{ nickname: 'lan', points: 3 }] } });
    controller.abort();
  });

  test('comments pushed in the same turn form one batch ordered by TikTok createTime', async () => {
    const { runner, controller, events } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);

    runner.pushComment(comment('slow', 'hot', 2900));
    runner.pushComment(comment('fast', 'hot', 2500));
    await flush();

    const ranks = events().flatMap((e: LiveEvent) => (e.kind === 'correct' ? [`${e.nickname}:${e.rank}`] : []));
    expect(ranks).toEqual(['fast:1', 'slow:2']);
    controller.abort();
  });

  test('wrong comments produce no messages', async () => {
    const { runner, controller, messages } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);
    const before = messages.length;

    runner.pushComment(comment('a', 'cold'));
    await flush();

    expect(messages.length).toBe(before);
    controller.abort();
  });

  test('seq numbers are strictly increasing', async () => {
    const { runner, controller, messages } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);
    runner.pushComment(comment('a', 'hot'));
    await vi.advanceTimersByTimeAsync(20000);

    const seqs = messages.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    controller.abort();
  });

  test('persists a snapshot when a round ends and when a gift is queued', async () => {
    const { runner, controller, persisted } = setup();
    runner.start(controller.signal);

    runner.pushGift({ uniqueId: 'm', nickname: 'Minh', diamondCount: 100, repeatCount: 1, receivedAt: 0 });
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.giftQueue).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(12000);
    expect(persisted).toHaveLength(2);
    expect(persisted[1]?.roundInSeason).toBe(1);
    controller.abort();
  });

  test('gift arrives during a round → next round uses gifted level', async () => {
    const { runner, controller, lastState } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);

    runner.pushGift({ uniqueId: 'm', nickname: 'Minh', diamondCount: 100, repeatCount: 1, receivedAt: 3000 });
    await vi.advanceTimersByTimeAsync(13000);

    expect(lastState()).toMatchObject({ state: { phase: 'countdown', round: { level: 4, giftBy: 'Minh' } } });
    controller.abort();
  });

  test('setConfig validates, saves, and applies from the next round', async () => {
    const { runner, controller, savedConfigs, lastState } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);

    expect(runner.setConfig({ roundSeconds: -5 })).toMatchObject({ ok: false });
    expect(savedConfigs).toHaveLength(0);

    expect(runner.setConfig({ roundSeconds: 20 })).toEqual({ ok: true });
    expect(savedConfigs[0]?.roundSeconds).toBe(20);
    expect(lastState()).toMatchObject({ state: { round: { endsAt: 12000 } } });

    await vi.advanceTimersByTimeAsync(13000);
    expect(lastState()).toMatchObject({ state: { phase: 'countdown', round: { endsAt: 18000 + 20000 } } });
    controller.abort();
  });

  test('commands: pause stops after the round, start resumes, skipRound ends now', async () => {
    const { runner, controller, lastState } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);

    runner.command('skipRound');
    expect(lastState()).toMatchObject({ state: { phase: 'result' } });

    runner.command('pause');
    await vi.advanceTimersByTimeAsync(10000);
    expect(lastState()).toMatchObject({ state: { phase: 'idle', paused: true } });
    expect(vi.getTimerCount()).toBe(0);

    runner.command('start');
    expect(lastState()).toMatchObject({ state: { phase: 'countdown', paused: false } });
    controller.abort();
  });

  test('source status changes are pushed as a snapshot', () => {
    const { runner, controller, lastState } = setup();
    runner.start(controller.signal);

    runner.setSourceStatus({ kind: 'connected', roomId: '123' });

    expect(lastState()).toMatchObject({ state: { source: { kind: 'connected', roomId: '123' } } });
    controller.abort();
  });

  test('abort clears every timer and ignores later input', async () => {
    const { runner, controller, messages } = setup();
    runner.start(controller.signal);
    controller.abort();

    expect(vi.getTimerCount()).toBe(0);
    const before = messages.length;
    runner.pushComment(comment('a', 'hot'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(messages.length).toBe(before);
  });

  test('restores from a snapshot and continues the season', () => {
    const snapshot: GameSnapshot = {
      season: 3,
      roundInSeason: 7,
      roundNumber: 40,
      leaderboard: [{ uniqueId: 'a', nickname: 'An', points: 9, lastScoredAt: 1 }],
      giftQueue: [],
      recentWordIds: [],
    };
    const { runner, controller, lastState } = setup(config, snapshot);

    runner.start(controller.signal);

    expect(lastState()).toMatchObject({
      state: { season: 3, roundInSeason: 7, leaderboard: [{ nickname: 'An', points: 9 }], round: { number: 41 } },
    });
    controller.abort();
  });

  test('a subscriber that throws does not break others', async () => {
    const { runner, controller, messages } = setup();
    runner.subscribe(() => {
      throw new Error('boom');
    });

    runner.start(controller.signal);

    expect(messages.length).toBeGreaterThan(0);
    controller.abort();
  });
});

describe('GameRunner helpers for the bot', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  test('currentAnswers is only available while a question is open', async () => {
    const { runner, controller } = setup();
    expect(runner.currentAnswers()).toBeNull();

    runner.start(controller.signal);
    expect(runner.currentAnswers()).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(runner.currentAnswers()).toEqual(['hot']);
    controller.abort();
  });

  test('bot status is pushed in the snapshot', () => {
    const { runner, controller, lastState } = setup();
    runner.start(controller.signal);

    runner.setBotStatus({ enabled: true, commentsPerSecond: 3, correctRatio: 0.2, giftsPerMinute: 2 });

    expect(lastState()).toMatchObject({ state: { bot: { enabled: true, commentsPerSecond: 3 } } });
    controller.abort();
  });
});

describe('GameRunner stats', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  test('counts comments, batches, gifts and broadcasts', async () => {
    const { runner, controller } = setup();
    runner.start(controller.signal);
    await vi.advanceTimersByTimeAsync(3000);

    runner.pushComment(comment('a', 'hot'));
    runner.pushComment(comment('b', 'cold'));
    await vi.advanceTimersByTimeAsync(0);
    runner.pushGift({ uniqueId: 'g', nickname: 'G', diamondCount: 1, repeatCount: 1, receivedAt: 3000 });

    expect(runner.stats()).toMatchObject({ comments: 2, commentBatches: 1, gifts: 1, correct: 1 });
    expect(runner.stats().broadcasts).toBeGreaterThan(3);
    controller.abort();
  });
});
