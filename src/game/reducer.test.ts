import { describe, expect, test } from 'vitest';
import { parseGameConfig, type GameConfig } from '../shared/config.js';
import { rankLeaderboard } from './leaderboard.js';
import { initialState, nextWakeAt, reduce, toSnapshot, type GameEvent, type GameState, type Notice } from './reducer.js';
import { seededRng } from './rng.js';
import type { ChatComment, Level, Word, WordBank } from './types.js';

const word = (en: string, vi: string, level: Level): Word => ({ id: en, en, alt: [], vi, level });
const words: WordBank = {
  1: [word('hot', 'nóng', 1)],
  2: [word('apple', 'quả táo', 2)],
  3: [word('banana', 'quả chuối', 3)],
  4: [word('elephant', 'con voi', 4)],
};

// Timeline với config này, start lúc t=0:
// countdown 0→2000 | revealing 2000→12000 | result →15000 | intermission →16000
// round 2: countdown →18000 | revealing →28000 | result →31000 | seasonEnd →36000 | round 3 countdown...
const config = parseGameConfig({
  roundSeconds: 10,
  countdownSeconds: 2,
  resultSeconds: 3,
  intermissionSeconds: 1,
  roundsPerSeason: 2,
  seasonEndSeconds: 5,
  randomLevelWeights: [1, 0, 0, 0],
  giftRoundsPerGift: 2,
  maxRevealRatio: 1,
});

class Harness {
  state: GameState;
  notices: Notice[] = [];
  private readonly rng = seededRng(1);
  private msg = 0;

  constructor(cfg: GameConfig = config) {
    this.state = initialState(cfg);
  }

  send(event: GameEvent, now: number): Notice[] {
    const out = reduce(this.state, event, { now, rng: this.rng, words });
    this.state = out.state;
    this.notices.push(...out.notices);
    return [...out.notices];
  }

  tick(now: number): Notice[] {
    return this.send({ kind: 'tick' }, now);
  }

  comment(uniqueId: string, text: string, receivedAt: number): Notice[] {
    const comment: ChatComment = { msgId: `m${++this.msg}`, uniqueId, nickname: uniqueId, text, receivedAt, createTime: receivedAt };
    return this.send({ kind: 'comments', comments: [comment] }, receivedAt);
  }

  gift(nickname: string, diamondCount: number, now: number, repeatCount = 1): Notice[] {
    return this.send({ kind: 'gift', gift: { uniqueId: nickname, nickname, diamondCount, repeatCount, receivedAt: now } }, now);
  }

  get phase(): string {
    return this.state.phase.name;
  }

  board(): readonly [string, number][] {
    return rankLeaderboard(this.state.leaderboard, 10).map((e) => [e.uniqueId, e.points]);
  }
}

const kinds = (notices: readonly Notice[]) => notices.map((n) => (n.kind === 'phaseChanged' ? `phase:${n.phase}` : n.kind));

describe('round lifecycle', () => {
  test('starts idle; start → countdown with a word picked', () => {
    const h = new Harness();
    expect(h.phase).toBe('idle');

    const notices = h.send({ kind: 'start' }, 0);

    expect(h.phase).toBe('countdown');
    expect(h.state.round?.word.en).toBe('hot');
    expect(h.state.round?.shownAt).toBe(2000);
    expect(h.state.round?.endsAt).toBe(12000);
    expect(kinds(notices)).toEqual(['phase:countdown']);
  });

  test('moves countdown → revealing → result → intermission → next countdown on time', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);

    h.tick(1999);
    expect(h.phase).toBe('countdown');
    h.tick(2000);
    expect(h.phase).toBe('revealing');
    h.tick(12000);
    expect(h.phase).toBe('result');
    expect(h.state.roundInSeason).toBe(1);
    h.tick(15000);
    expect(h.phase).toBe('intermission');
    h.tick(16000);
    expect(h.phase).toBe('countdown');
    expect(h.state.roundNumber).toBe(2);
  });

  test('reveals letters on schedule with the right characters', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    // "hot", minHidden 1 → 2 chữ lộ ở 2000 + 10000/3 và 2000 + 20000/3
    const first = h.tick(5333);
    const second = h.tick(8667);

    const reveals = [...first, ...second].filter((n) => n.kind === 'letterRevealed');
    expect(reveals).toHaveLength(2);
    for (const r of reveals) {
      if (r.kind !== 'letterRevealed') throw new Error('unreachable');
      expect('hot'[r.index]).toBe(r.char);
    }
    expect(h.state.round?.revealedCount).toBe(2);
  });

  test('maxRevealRatio from config limits letters revealed in a real round', () => {
    const h = new Harness(parseGameConfig({ ...config, maxRevealRatio: 0.5, randomLevelWeights: [0, 0, 0, 1] }));
    h.send({ kind: 'start' }, 0);

    h.tick(12000);

    // "elephant" 8 chữ × 0.5 = 4 chữ
    expect(h.notices.filter((n) => n.kind === 'letterRevealed')).toHaveLength(4);
  });

  test('nextWakeAt points to the next letter or phase deadline', () => {
    const h = new Harness();
    expect(nextWakeAt(h.state)).toBeNull();

    h.send({ kind: 'start' }, 0);
    expect(nextWakeAt(h.state)).toBe(2000);

    h.tick(2000);
    expect(nextWakeAt(h.state)).toBe(5333);
  });

  test('catches up deterministically when a tick is slightly late', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);

    h.tick(12500);

    expect(h.phase).toBe('result');
    expect(h.state.phase).toMatchObject({ endsAt: 15000 });
  });

  test('restarts the schedule from now after a long freeze instead of replaying many rounds', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);

    h.tick(10 * 60_000);

    expect(h.state.roundNumber).toBeLessThanOrEqual(2);
  });
});

describe('answers in realtime', () => {
  test('correct comment is scored immediately and updates leaderboard', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    const notices = h.comment('lan', 'hot', 4300);

    expect(notices).toEqual([
      { kind: 'correctAnswer', answer: { uniqueId: 'lan', nickname: 'lan', rank: 1, points: 3, elapsedMs: 2300, receivedAt: 4300 } },
    ]);
    expect(h.board()).toEqual([['lan', 3]]);
  });

  test('comments during countdown or result are ignored', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);

    expect(h.comment('a', 'hot', 1000)).toEqual([]);
    h.tick(12000);
    expect(h.comment('b', 'hot', 12500)).toEqual([]);
    expect(h.board()).toEqual([]);
  });

  test('round does not end early when all ranks are filled', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    for (const [i, u] of ['a', 'b', 'c', 'd'].entries()) h.comment(u, 'hot', 3000 + i);

    expect(h.phase).toBe('revealing');
    expect(h.board()).toEqual([
      ['a', 3],
      ['b', 2],
      ['c', 1],
    ]);
    expect(h.state.round?.correct).toHaveLength(4);
  });

  test('roundEnded notice carries word and winners', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);
    h.comment('a', 'hot', 3000);

    const notices = h.tick(12000);

    const ended = notices.find((n) => n.kind === 'roundEnded');
    expect(ended).toMatchObject({ kind: 'roundEnded', word: { en: 'hot' }, winners: [{ uniqueId: 'a', rank: 1 }] });
  });

  test('skipRound ends the current question immediately', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    h.send({ kind: 'skipRound' }, 4000);

    expect(h.phase).toBe('result');
    expect(h.state.phase).toMatchObject({ endsAt: 7000 });
  });
});

describe('season', () => {
  test('after roundsPerSeason rounds shows seasonEnd, then resets leaderboard', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);
    h.comment('a', 'hot', 3000);
    h.tick(18000);
    h.comment('b', 'hot', 19000);

    h.tick(31000);
    expect(h.phase).toBe('seasonEnd');
    expect(h.board()).toEqual([
      ['a', 3],
      ['b', 3],
    ]);

    const notices = h.tick(36000);
    expect(kinds(notices)).toContain('seasonReset');
    expect(h.phase).toBe('countdown');
    expect(h.board()).toEqual([]);
    expect(h.state.season).toBe(2);
    expect(h.state.roundInSeason).toBe(0);
  });

  test('resetLeaderboard command clears scores and starts a new season', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);
    h.comment('a', 'hot', 3000);

    h.send({ kind: 'resetLeaderboard' }, 4000);

    expect(h.board()).toEqual([]);
    expect(h.state.season).toBe(2);
    expect(h.state.roundInSeason).toBe(0);
  });
});

describe('gifts', () => {
  test('gift changes difficulty of the NEXT rounds only, for giftRoundsPerGift rounds', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    const notices = h.gift('minh', 100, 3000);
    expect(notices).toEqual([{ kind: 'giftQueued', nickname: 'minh', level: 4, rounds: 2 }]);
    expect(h.state.round?.word.en).toBe('hot');

    h.tick(16000);
    expect(h.state.round?.word.en).toBe('elephant');
    expect(h.state.round?.source).toEqual({ kind: 'gift', nickname: 'minh' });
    h.tick(31000);
    h.tick(36000); // season end → round 3
    expect(h.state.round?.word.en).toBe('elephant');
    h.tick(52000); // round 4
    expect(h.state.round?.source).toEqual({ kind: 'random' });
  });

  test('several gifts are played one after another (FIFO)', () => {
    const h = new Harness(parseGameConfig({ ...config, giftRoundsPerGift: 1, roundsPerSeason: 100 }));
    h.send({ kind: 'start' }, 0);
    h.gift('a', 5, 500);
    h.gift('b', 30, 600);

    h.tick(16000);
    expect(h.state.round?.word.en).toBe('apple');
    h.tick(32000);
    expect(h.state.round?.word.en).toBe('banana');
  });

  test('combo value uses diamondCount × repeatCount', () => {
    const h = new Harness();
    expect(h.gift('a', 1, 0, 30)).toEqual([{ kind: 'giftQueued', nickname: 'a', level: 3, rounds: 2 }]);
  });

  test('rejects gifts when the queue is full', () => {
    const h = new Harness(parseGameConfig({ ...config, giftQueueMax: 1 }));
    h.gift('a', 5, 0);

    expect(h.gift('b', 5, 1)).toEqual([{ kind: 'giftRejected', nickname: 'b', reason: 'queueFull' }]);
  });

  test('rejects gifts below the lowest tier', () => {
    const h = new Harness(parseGameConfig({ ...config, giftTiers: [{ minDiamonds: 10, level: 2 }] }));

    expect(h.gift('a', 1, 0)).toEqual([{ kind: 'giftRejected', nickname: 'a', reason: 'belowTier' }]);
  });
});

describe('snapshot (restart mid-season)', () => {
  test('restores leaderboard, season progress and gift queue, then continues the season', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);
    h.comment('a', 'hot', 3000);
    h.gift('g', 100, 3500);
    h.tick(12000);

    const restored = new Harness();
    restored.state = initialState(config, JSON.parse(JSON.stringify(toSnapshot(h.state))));

    expect(restored.phase).toBe('idle');
    expect(restored.board()).toEqual([['a', 3]]);
    expect(restored.state.roundInSeason).toBe(1);
    restored.send({ kind: 'start' }, 50_000);
    expect(restored.state.round?.word.en).toBe('elephant');
    expect(restored.state.roundNumber).toBe(2);
  });
});

describe('admin', () => {
  test('setConfig applies from the next round, not the current one', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    h.send({ kind: 'setConfig', config: parseGameConfig({ ...config, roundSeconds: 30 }) }, 3000);
    expect(h.state.round?.endsAt).toBe(12000);

    h.tick(16000);
    expect(h.state.round?.endsAt).toBe(18000 + 30000);
  });

  test('setConfig while idle applies immediately', () => {
    const h = new Harness();

    h.send({ kind: 'setConfig', config: parseGameConfig({ ...config, countdownSeconds: 5 }) }, 0);
    h.send({ kind: 'start' }, 0);

    expect(h.state.round?.shownAt).toBe(5000);
  });

  test('pause stops after the current round; start resumes', () => {
    const h = new Harness();
    h.send({ kind: 'start' }, 0);
    h.tick(2000);

    h.send({ kind: 'pause' }, 3000);
    expect(h.phase).toBe('revealing');

    h.tick(16000);
    expect(h.phase).toBe('idle');
    expect(nextWakeAt(h.state)).toBeNull();

    h.send({ kind: 'start' }, 20000);
    expect(h.phase).toBe('countdown');
  });
});
