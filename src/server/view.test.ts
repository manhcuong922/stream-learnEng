import { describe, expect, test } from 'vitest';
import { initialState, reduce, type GameState } from '../game/reducer.js';
import { seededRng } from '../game/rng.js';
import type { WordBank } from '../game/types.js';
import { parseGameConfig } from '../shared/config.js';
import { toLiveEvent, toOverlayState } from './view.js';

const words: WordBank = {
  1: [{ id: 'hot', en: 'hot', alt: [], vi: 'nóng', level: 1 }],
  2: [],
  3: [],
  4: [],
};
const config = parseGameConfig({ roundSeconds: 10, countdownSeconds: 2, pointsByRank: [3, 2], randomLevelWeights: [1, 0, 0, 0], maxRevealRatio: 1 });
const rng = seededRng(1);

function at(now: number, state: GameState, ...events: Parameters<typeof reduce>[1][]): GameState {
  return events.reduce((s, e) => reduce(s, e, { now, rng, words }).state, state);
}

const source = { kind: 'none' } as const;

describe('toOverlayState', () => {
  test('idle state has no round', () => {
    const view = toOverlayState(initialState(config), source, 123);

    expect(view).toMatchObject({ phase: 'idle', phaseEndsAt: null, round: null, serverNow: 123, season: 1 });
  });

  test('countdown hides prompt, letters and answer', () => {
    const state = at(0, initialState(config), { kind: 'start' });

    const view = toOverlayState(state, source, 0);

    expect(view.phase).toBe('countdown');
    expect(view.round).toMatchObject({ prompt: null, letters: [], answer: null, giftBy: null, level: 1 });
  });

  test('revealing shows prompt and only revealed letters, never the answer', () => {
    let state = at(0, initialState(config), { kind: 'start' });
    state = at(2000, state, { kind: 'tick' });
    state = at(5333, state, { kind: 'tick' });

    const round = toOverlayState(state, source, 5333).round;

    expect(round?.prompt).toBe('nóng');
    expect(round?.letters).toHaveLength(3);
    expect(round?.letters.filter((l) => l !== null)).toHaveLength(1);
    expect(round?.answer).toBeNull();
  });

  test('result shows full word, winners limited to top N and total correct count', () => {
    let state = at(0, initialState(config), { kind: 'start' });
    state = at(2000, state, { kind: 'tick' });
    const comments = ['a', 'b', 'c'].map((u, i) => ({
      msgId: `${i}`,
      uniqueId: u,
      nickname: u.toUpperCase(),
      text: 'hot',
      receivedAt: 3000 + i,
      createTime: 3000 + i,
    }));
    state = at(3002, state, { kind: 'comments', comments });
    state = at(12000, state, { kind: 'tick' });

    const view = toOverlayState(state, source, 12000);

    expect(view.round).toMatchObject({ answer: 'hot', letters: ['h', 'o', 't'], correctCount: 3 });
    expect(view.round?.winners.map((w) => w.nickname)).toEqual(['A', 'B']);
    expect(view.leaderboard).toEqual([
      { rank: 1, nickname: 'A', points: 3 },
      { rank: 2, nickname: 'B', points: 2 },
    ]);
  });

  test('gift queue preview and gift source are exposed', () => {
    let state = at(0, initialState(config), {
      kind: 'gift',
      gift: { uniqueId: 'm', nickname: 'Minh', diamondCount: 1, repeatCount: 1, receivedAt: 0 },
    });
    expect(toOverlayState(state, source, 0).giftQueue).toEqual([{ nickname: 'Minh', level: 1, roundsLeft: 3 }]);

    state = at(0, state, { kind: 'start' });
    expect(toOverlayState(state, source, 0).round?.giftBy).toBe('Minh');
  });
});

describe('toLiveEvent', () => {
  test('maps notices to live events and drops phase changes (sent as snapshot)', () => {
    expect(toLiveEvent({ kind: 'phaseChanged', phase: 'result' })).toBeNull();
    expect(
      toLiveEvent({
        kind: 'correctAnswer',
        answer: { uniqueId: 'a', nickname: 'A', rank: 1, points: 3, elapsedMs: 1200, receivedAt: 5 },
      }),
    ).toEqual({ kind: 'correct', nickname: 'A', rank: 1, points: 3, elapsedMs: 1200 });
    expect(toLiveEvent({ kind: 'letterRevealed', index: 1, char: 'o' })).toEqual({ kind: 'letter', index: 1, char: 'o' });
  });
});
