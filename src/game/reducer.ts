import type { GameConfig } from '../shared/config.js';
import { enqueueGift, giftValue, levelForDiamonds, takeNextLevel } from './difficulty.js';
import { addPoints, emptyLeaderboard, type Leaderboard } from './leaderboard.js';
import { pickWord } from './picker.js';
import { buildRevealPlan } from './reveal.js';
import type { Rng } from './rng.js';
import { scoreComments } from './scoring.js';
import type {
  ChatComment,
  CorrectAnswer,
  GiftEntry,
  GiftReceived,
  Level,
  RevealStep,
  RoundSource,
  Word,
  WordBank,
} from './types.js';

/** Trễ quá ngưỡng này (máy ngủ, treo) thì chạy lại lịch từ `now` thay vì "bù" nhiều vòng một lúc. */
const LAG_RESET_MS = 60_000;
const MAX_TRANSITIONS_PER_EVENT = 100;

export type Phase =
  | { readonly name: 'idle' }
  | { readonly name: 'countdown'; readonly endsAt: number }
  | { readonly name: 'revealing'; readonly endsAt: number }
  | { readonly name: 'result'; readonly endsAt: number }
  | { readonly name: 'intermission'; readonly endsAt: number }
  | { readonly name: 'seasonEnd'; readonly endsAt: number };

export type PhaseName = Phase['name'];

export interface Round {
  readonly number: number;
  readonly word: Word;
  readonly level: Level;
  readonly source: RoundSource;
  readonly shownAt: number;
  readonly endsAt: number;
  readonly plan: readonly RevealStep[];
  readonly revealedCount: number;
  readonly correct: readonly CorrectAnswer[];
}

export interface GameState {
  /** Config đang áp dụng cho vòng hiện tại. */
  readonly config: GameConfig;
  /** Config mới từ admin, áp dụng khi bắt đầu vòng kế tiếp. */
  readonly pendingConfig: GameConfig | null;
  readonly phase: Phase;
  readonly round: Round | null;
  readonly paused: boolean;
  readonly season: number;
  readonly roundInSeason: number;
  readonly roundNumber: number;
  readonly leaderboard: Leaderboard;
  readonly giftQueue: readonly GiftEntry[];
  readonly recentWordIds: readonly string[];
}

export type GameEvent =
  | { readonly kind: 'tick' }
  | { readonly kind: 'comments'; readonly comments: readonly ChatComment[] }
  | { readonly kind: 'gift'; readonly gift: GiftReceived }
  | { readonly kind: 'start' }
  | { readonly kind: 'pause' }
  | { readonly kind: 'skipRound' }
  | { readonly kind: 'resetLeaderboard' }
  | { readonly kind: 'setConfig'; readonly config: GameConfig };

export type Notice =
  | { readonly kind: 'phaseChanged'; readonly phase: PhaseName }
  | { readonly kind: 'letterRevealed'; readonly index: number; readonly char: string }
  | { readonly kind: 'correctAnswer'; readonly answer: CorrectAnswer }
  | { readonly kind: 'giftQueued'; readonly nickname: string; readonly level: Level; readonly rounds: number }
  | { readonly kind: 'giftRejected'; readonly nickname: string; readonly reason: 'queueFull' | 'belowTier' }
  | { readonly kind: 'roundEnded'; readonly word: Word; readonly winners: readonly CorrectAnswer[] }
  | { readonly kind: 'seasonReset'; readonly season: number };

export interface GameContext {
  readonly now: number;
  readonly rng: Rng;
  readonly words: WordBank;
}

export interface ReduceResult {
  readonly state: GameState;
  readonly notices: readonly Notice[];
}

/** Phần state được lưu xuống đĩa để tắt/mở app giữa mùa vẫn chạy tiếp. */
export interface GameSnapshot {
  readonly season: number;
  readonly roundInSeason: number;
  readonly roundNumber: number;
  readonly leaderboard: readonly { uniqueId: string; nickname: string; points: number; lastScoredAt: number }[];
  readonly giftQueue: readonly GiftEntry[];
  readonly recentWordIds: readonly string[];
}

export function initialState(config: GameConfig, snapshot?: GameSnapshot): GameState {
  return {
    config,
    pendingConfig: null,
    phase: { name: 'idle' },
    round: null,
    paused: false,
    season: snapshot?.season ?? 1,
    roundInSeason: snapshot?.roundInSeason ?? 0,
    roundNumber: snapshot?.roundNumber ?? 0,
    leaderboard: new Map((snapshot?.leaderboard ?? []).map((e) => [e.uniqueId, { ...e }])),
    giftQueue: snapshot?.giftQueue ?? [],
    recentWordIds: snapshot?.recentWordIds ?? [],
  };
}

export function toSnapshot(state: GameState): GameSnapshot {
  return {
    season: state.season,
    roundInSeason: state.roundInSeason,
    roundNumber: state.roundNumber,
    leaderboard: [...state.leaderboard.values()].map((e) => ({ ...e })),
    giftQueue: state.giftQueue,
    recentWordIds: state.recentWordIds,
  };
}

/** Thời điểm runner cần gọi `tick` tiếp theo; null = không cần (idle). */
export function nextWakeAt(state: GameState): number | null {
  const { phase, round } = state;
  if (phase.name === 'idle') return null;
  if (phase.name === 'revealing' && round) {
    const nextLetter = round.plan[round.revealedCount];
    if (nextLetter && nextLetter.at < phase.endsAt) return nextLetter.at;
  }
  return phase.endsAt;
}

export function reduce(state: GameState, event: GameEvent, ctx: GameContext): ReduceResult {
  switch (event.kind) {
    case 'tick':
      return advance(state, ctx);
    case 'comments':
      return onComments(state, event.comments);
    case 'gift':
      return onGift(state, event.gift);
    case 'start': {
      const resumed = { ...state, paused: false };
      return state.phase.name === 'idle' ? startRound(resumed, ctx.now, ctx) : { state: resumed, notices: [] };
    }
    case 'pause':
      return { state: { ...state, paused: true }, notices: [] };
    case 'skipRound':
      return onSkip(state, ctx);
    case 'resetLeaderboard':
      return {
        state: { ...state, leaderboard: emptyLeaderboard(), season: state.season + 1, roundInSeason: 0 },
        notices: [{ kind: 'seasonReset', season: state.season + 1 }],
      };
    case 'setConfig':
      return state.phase.name === 'idle'
        ? { state: { ...state, config: event.config, pendingConfig: null }, notices: [] }
        : { state: { ...state, pendingConfig: event.config }, notices: [] };
  }
}

function advance(initial: GameState, ctx: GameContext): ReduceResult {
  let state = initial;
  const notices: Notice[] = [];

  for (let i = 0; i < MAX_TRANSITIONS_PER_EVENT; i++) {
    const wakeAt = nextWakeAt(state);
    if (wakeAt === null || wakeAt > ctx.now) break;
    const step = transition(state, ctx);
    state = step.state;
    notices.push(...step.notices);
  }
  return { state, notices };
}

/** Thực hiện đúng 1 bước đã tới hạn: lộ 1 chữ hoặc chuyển phase. */
function transition(state: GameState, ctx: GameContext): ReduceResult {
  const { phase, round } = state;
  if (phase.name === 'idle') return { state, notices: [] };

  if (phase.name === 'revealing' && round) {
    const nextLetter = round.plan[round.revealedCount];
    if (nextLetter && nextLetter.at < phase.endsAt && nextLetter.at <= ctx.now) {
      return {
        state: { ...state, round: { ...round, revealedCount: round.revealedCount + 1 } },
        notices: [{ kind: 'letterRevealed', index: nextLetter.index, char: round.word.en[nextLetter.index] ?? '' }],
      };
    }
  }

  const lagged = ctx.now - phase.endsAt > LAG_RESET_MS;
  const anchor = lagged ? ctx.now : phase.endsAt;

  switch (phase.name) {
    case 'countdown': {
      if (!round) return startRound(state, anchor, ctx);
      const shifted = lagged ? shiftRound(round, anchor - round.shownAt) : round;
      return enterPhase({ ...state, round: shifted }, { name: 'revealing', endsAt: shifted.endsAt });
    }
    case 'revealing':
      return endRound(state, anchor);
    case 'result':
      return state.roundInSeason >= state.config.roundsPerSeason
        ? enterPhase(state, { name: 'seasonEnd', endsAt: anchor + state.config.seasonEndSeconds * 1000 })
        : enterPhase(state, { name: 'intermission', endsAt: anchor + state.config.intermissionSeconds * 1000 });
    case 'intermission':
      return state.paused ? enterPhase(state, { name: 'idle' }) : startRound(state, anchor, ctx);
    case 'seasonEnd': {
      const season = state.season + 1;
      const reset = { ...state, leaderboard: emptyLeaderboard(), season, roundInSeason: 0 };
      const next = reset.paused ? enterPhase(reset, { name: 'idle' }) : startRound(reset, anchor, ctx);
      return { state: next.state, notices: [{ kind: 'seasonReset', season }, ...next.notices] };
    }
  }
}

function startRound(state: GameState, at: number, ctx: GameContext): ReduceResult {
  const config = state.pendingConfig ?? state.config;
  const next = takeNextLevel(state.giftQueue, config.randomLevelWeights, ctx.rng);
  const word = pickWord(ctx.words, next.level, state.recentWordIds, ctx.rng);
  const shownAt = at + config.countdownSeconds * 1000;
  const durationMs = config.roundSeconds * 1000;
  const roundNumber = state.roundNumber + 1;

  const round: Round = {
    number: roundNumber,
    word,
    level: word.level,
    source: next.source,
    shownAt,
    endsAt: shownAt + durationMs,
    plan: buildRevealPlan({ length: word.en.length, shownAt, durationMs, minHidden: config.minHiddenLetters, maxRatio: config.maxRevealRatio, rng: ctx.rng }),
    revealedCount: 0,
    correct: [],
  };

  return enterPhase(
    {
      ...state,
      config,
      pendingConfig: null,
      round,
      roundNumber,
      giftQueue: next.queue,
      recentWordIds: config.noRepeatWindow === 0 ? [] : [...state.recentWordIds, word.id].slice(-config.noRepeatWindow),
    },
    { name: 'countdown', endsAt: shownAt },
  );
}

function endRound(state: GameState, at: number): ReduceResult {
  const round = state.round;
  const ended = enterPhase(
    { ...state, roundInSeason: state.roundInSeason + 1 },
    { name: 'result', endsAt: at + state.config.resultSeconds * 1000 },
  );
  if (!round) return ended;
  return {
    state: ended.state,
    notices: [...ended.notices, { kind: 'roundEnded', word: round.word, winners: round.correct }],
  };
}

function onComments(state: GameState, comments: readonly ChatComment[]): ReduceResult {
  const round = state.round;
  if (state.phase.name !== 'revealing' || !round) return { state, notices: [] };

  const { correct, newAnswers } = scoreComments(round, comments, state.config);
  if (newAnswers.length === 0) return { state, notices: [] };

  const leaderboard = newAnswers.reduce(
    (board, a) => addPoints(board, { uniqueId: a.uniqueId, nickname: a.nickname, points: a.points, at: a.receivedAt }),
    state.leaderboard,
  );
  return {
    state: { ...state, leaderboard, round: { ...round, correct } },
    notices: newAnswers.map((answer) => ({ kind: 'correctAnswer', answer })),
  };
}

function onGift(state: GameState, gift: GiftReceived): ReduceResult {
  const config = state.pendingConfig ?? state.config;
  const level = levelForDiamonds(giftValue(gift, config.giftValueMode), config.giftTiers);
  if (level === null) {
    return { state, notices: [{ kind: 'giftRejected', nickname: gift.nickname, reason: 'belowTier' }] };
  }

  const entry: GiftEntry = { uniqueId: gift.uniqueId, nickname: gift.nickname, level, roundsLeft: config.giftRoundsPerGift };
  const { queue, accepted } = enqueueGift(state.giftQueue, entry, config.giftQueueMax);
  if (!accepted) {
    return { state, notices: [{ kind: 'giftRejected', nickname: gift.nickname, reason: 'queueFull' }] };
  }
  return {
    state: { ...state, giftQueue: queue },
    notices: [{ kind: 'giftQueued', nickname: gift.nickname, level, rounds: config.giftRoundsPerGift }],
  };
}

function onSkip(state: GameState, ctx: GameContext): ReduceResult {
  if (state.phase.name !== 'countdown' && state.phase.name !== 'revealing') return { state, notices: [] };
  return endRound(state, ctx.now);
}

function enterPhase(state: GameState, phase: Phase): ReduceResult {
  return { state: { ...state, phase }, notices: [{ kind: 'phaseChanged', phase: phase.name }] };
}

function shiftRound(round: Round, deltaMs: number): Round {
  if (deltaMs === 0) return round;
  return {
    ...round,
    shownAt: round.shownAt + deltaMs,
    endsAt: round.endsAt + deltaMs,
    plan: round.plan.map((s) => ({ ...s, at: s.at + deltaMs })),
  };
}
