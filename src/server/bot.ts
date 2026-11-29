import { z } from 'zod';
import { randomInt, type Rng } from '../game/rng.js';
import type { ChatComment, GiftReceived } from '../game/types.js';

export const BotSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    commentsPerSecond: z.number().min(0.2).max(50).default(3),
    correctRatio: z.number().min(0).max(1).default(0.2),
    giftsPerMinute: z.number().min(0).max(60).default(2),
  })
  .strict();

export type BotSettings = Readonly<z.output<typeof BotSettingsSchema>>;
export const DEFAULT_BOT_SETTINGS: BotSettings = BotSettingsSchema.parse({});

export function parseBotSettings(input: unknown): BotSettings {
  return BotSettingsSchema.parse(input);
}

export interface BotTarget {
  readonly pushComment: (comment: ChatComment) => void;
  readonly pushGift: (gift: GiftReceived) => void;
  /** Đáp án câu đang mở; null nếu không có câu nào đang hỏi. */
  readonly currentAnswers: () => readonly string[] | null;
}

export interface BotOptions {
  readonly target: BotTarget;
  readonly rng: Rng;
  readonly now: () => number;
  readonly onStatus?: (settings: BotSettings) => void;
}

const NAMES = [
  'Lan', 'Minh', 'Hùng', 'Mai', 'Tuấn', 'Linh', 'Khoa', 'Trang', 'Nam', 'Hà', 'Phúc', 'Vy', 'Long', 'Thảo',
  'Đức', 'Ngọc', 'Quân', 'Yến', 'Bảo', 'Châu', 'Sơn', 'My', 'Dũng', 'Hiền', 'Tâm', 'Anh 🌸', 'Kiên ⚡', 'Nhi 💖',
];
const WRONG = ['cold', 'water', 'happy', 'school', 'friend', 'river', 'table', 'yellow', 'quick', 'dream', 'hello', 'ok', '???', 'khó quá', '🔥🔥'];
const DIAMONDS = [1, 1, 1, 1, 5, 5, 30, 100];

/** Người xem giả: bơm comment/quà vào game để tổng duyệt khi chưa có TikTok. */
export class Bot {
  private current: BotSettings = DEFAULT_BOT_SETTINGS;
  private timers: ReturnType<typeof setInterval>[] = [];
  private seq = 0;
  private abortListener: { signal: AbortSignal; fn: () => void } | null = null;

  constructor(private readonly options: BotOptions) {}

  settings(): BotSettings {
    return this.current;
  }

  configure(settings: BotSettings, signal: AbortSignal): void {
    this.clearTimers();
    this.current = signal.aborted ? { ...settings, enabled: false } : settings;

    if (this.current.enabled) {
      this.watchAbort(signal);
      this.timers.push(setInterval(() => this.sendComment(), 1000 / this.current.commentsPerSecond));
      if (this.current.giftsPerMinute > 0) {
        this.timers.push(setInterval(() => this.sendGift(), 60_000 / this.current.giftsPerMinute));
      }
    }
    this.options.onStatus?.(this.current);
  }

  private watchAbort(signal: AbortSignal): void {
    if (this.abortListener?.signal === signal) return;
    if (this.abortListener) this.abortListener.signal.removeEventListener('abort', this.abortListener.fn);
    const fn = () => this.configure({ ...this.current, enabled: false }, signal);
    signal.addEventListener('abort', fn, { once: true });
    this.abortListener = { signal, fn };
  }

  private clearTimers(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  private pick<T>(items: readonly T[]): T {
    return items[randomInt(items.length, this.options.rng)]!;
  }

  private sendComment(): void {
    const { rng, now, target } = this.options;
    const answers = target.currentAnswers();
    const name = this.pick(NAMES);
    let text = this.pick(WRONG);
    if (answers && answers.length > 0 && rng() < this.current.correctRatio) {
      const answer = this.pick(answers);
      text = this.pick([answer, answer.toUpperCase(), `${answer}!`, `${answer} nha`]);
    }
    const at = now();
    target.pushComment({ msgId: `bot-${++this.seq}`, uniqueId: `bot:${name}`, nickname: name, text, receivedAt: at, createTime: at });
  }

  private sendGift(): void {
    const name = this.pick(NAMES);
    this.options.target.pushGift({
      uniqueId: `bot:${name}`,
      nickname: name,
      diamondCount: this.pick(DIAMONDS),
      repeatCount: 1,
      receivedAt: this.options.now(),
    });
  }
}
