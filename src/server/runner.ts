import { initialState, nextWakeAt, reduce, toSnapshot, type GameEvent, type GameSnapshot, type GameState } from '../game/reducer.js';
import type { Rng } from '../game/rng.js';
import type { ChatComment, GiftReceived, WordBank } from '../game/types.js';
import { mergeGameConfig, type GameConfig } from '../shared/config.js';
import type { AdminCommand, BotStatusView, ServerMessage, SourceStatusView } from '../shared/protocol.js';
import { toLiveEvent, toOverlayState } from './view.js';

export interface RunnerOptions {
  readonly config: GameConfig;
  readonly words: WordBank;
  readonly snapshot?: GameSnapshot;
  readonly rng: Rng;
  readonly now: () => number;
  readonly onPersist?: (snapshot: GameSnapshot) => void;
  readonly onConfigSaved?: (config: GameConfig) => void;
  readonly onError?: (error: unknown) => void;
}

export type ConfigResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

type Listener = (message: ServerMessage) => void;

export interface RunnerStats {
  readonly comments: number;
  readonly commentBatches: number;
  readonly correct: number;
  readonly gifts: number;
  readonly broadcasts: number;
  readonly listeners: number;
}

const PERSIST_ON = new Set(['roundEnded', 'seasonReset', 'giftQueued']);

/**
 * Giữ state game, nối input (comment/gift/admin) với reducer thuần và đẩy kết quả cho client.
 * - Comment tới trong cùng 1 lượt event loop gom thành 1 batch (microtask) → chấm ngay, không đợi tick.
 * - Chỉ 1 setTimeout tới deadline gần nhất; abort signal clear hết.
 */
export class GameRunner {
  private state: GameState;
  private source: SourceStatusView = { kind: 'none' };
  private bot: BotStatusView = { enabled: false, commentsPerSecond: 0, correctRatio: 0, giftsPerMinute: 0 };
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: ChatComment[] = [];
  private flushQueued = false;
  private stopped = true;
  private readonly listeners = new Set<Listener>();
  private counters = { comments: 0, commentBatches: 0, correct: 0, gifts: 0, broadcasts: 0 };

  constructor(private readonly options: RunnerOptions) {
    this.state = initialState(options.config, options.snapshot);
  }

  start(signal: AbortSignal): void {
    if (signal.aborted) return;
    this.stopped = false;
    signal.addEventListener('abort', () => this.stop(), { once: true });
    this.dispatch({ kind: 'start' }, true);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Snapshot hiện tại cho client mới kết nối hoặc xin resync. */
  snapshotMessage(): ServerMessage {
    return { type: 'snapshot', seq: this.seq, state: toOverlayState(this.state, this.source, this.options.now(), this.bot) };
  }

  pushComment(comment: ChatComment): void {
    if (this.stopped) return;
    this.counters.comments++;
    this.pending.push(comment);
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      const comments = this.pending;
      this.pending = [];
      if (!this.stopped && comments.length > 0) {
        this.counters.commentBatches++;
        this.dispatch({ kind: 'comments', comments });
      }
    });
  }

  pushGift(gift: GiftReceived): void {
    if (this.stopped) return;
    this.counters.gifts++;
    this.dispatch({ kind: 'gift', gift });
  }

  command(command: AdminCommand): void {
    if (!this.stopped) this.dispatch({ kind: command }, true);
  }

  setConfig(patch: unknown): ConfigResult {
    let next: GameConfig;
    try {
      next = mergeGameConfig(this.state.pendingConfig ?? this.state.config, patch);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    this.dispatch({ kind: 'setConfig', config: next }, true);
    this.options.onConfigSaved?.(next);
    return { ok: true };
  }

  stats(): RunnerStats {
    return { ...this.counters, listeners: this.listeners.size };
  }

  /** State cần lưu xuống đĩa (gọi khi tắt app để không mất điểm của câu đang chạy). */
  persistable(): GameSnapshot {
    return toSnapshot(this.state);
  }

  /** Config admin đang thấy: config chờ áp dụng nếu có, không thì config hiện tại. */
  effectiveConfig(): GameConfig {
    return this.state.pendingConfig ?? this.state.config;
  }

  setBotStatus(status: BotStatusView): void {
    this.bot = status;
    this.broadcast(this.snapshotMessage());
  }

  /** Đáp án được chấp nhận của câu đang hỏi; null nếu không ở phase revealing. */
  currentAnswers(): readonly string[] | null {
    const round = this.state.round;
    if (this.state.phase.name !== 'revealing' || !round) return null;
    return [round.word.en, ...round.word.alt];
  }

  setSourceStatus(status: SourceStatusView): void {
    this.source = status;
    this.broadcast(this.snapshotMessage());
  }

  private dispatch(event: GameEvent, forceSnapshot = false): void {
    const now = this.options.now();
    let out;
    try {
      out = reduce(this.state, event, { now, rng: this.options.rng, words: this.options.words });
    } catch (error) {
      this.options.onError?.(error);
      return;
    }
    this.state = out.state;

    for (const notice of out.notices) {
      if (notice.kind === 'correctAnswer') this.counters.correct++;
      const live = toLiveEvent(notice);
      if (live) this.broadcast({ type: 'event', seq: 0, at: now, event: live });
    }
    if (forceSnapshot || out.notices.length > 0) this.broadcast(this.snapshotMessage());
    if (out.notices.some((n) => PERSIST_ON.has(n.kind))) this.options.onPersist?.(toSnapshot(this.state));

    this.schedule(now);
  }

  private schedule(now: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.stopped) return;
    const wakeAt = nextWakeAt(this.state);
    if (wakeAt === null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.dispatch({ kind: 'tick' });
    }, Math.max(0, wakeAt - now));
  }

  private broadcast(message: ServerMessage): void {
    const stamped = { ...message, seq: ++this.seq } as ServerMessage;
    this.counters.broadcasts++;
    for (const listener of this.listeners) {
      try {
        listener(stamped);
      } catch (error) {
        this.options.onError?.(error);
      }
    }
  }

  private stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = [];
  }
}
