// Hợp đồng duy nhất giữa server và overlay/admin. Overlay chỉ hiển thị những gì ở đây.
import { z } from 'zod';
import type { AudioView } from './audio.js';

export type PhaseName = 'idle' | 'countdown' | 'revealing' | 'result' | 'intermission' | 'seasonEnd';
export type LevelNumber = 1 | 2 | 3 | 4;

export type SourceStatusView =
  | { readonly kind: 'none' }
  | { readonly kind: 'connecting'; readonly attempt: number }
  | { readonly kind: 'connected'; readonly roomId: string }
  | { readonly kind: 'offline'; readonly retryInMs: number; readonly reason: string }
  | { readonly kind: 'stopped' };

export interface CorrectView {
  readonly nickname: string;
  readonly rank: number;
  readonly points: number;
  readonly elapsedMs: number;
}

export interface RoundView {
  readonly number: number;
  readonly level: LevelNumber;
  /** Tên người tặng quà quyết định độ khó câu này; null = random. */
  readonly giftBy: string | null;
  /** Nghĩa tiếng Việt — null khi đang đếm ngược (chưa hiện đề). */
  readonly prompt: string | null;
  /** Mỗi ô 1 chữ: chữ đã lộ hoặc null; rỗng khi đang đếm ngược. */
  readonly letters: readonly (string | null)[];
  /** Đáp án — chỉ có từ phase result trở đi. */
  readonly answer: string | null;
  readonly shownAt: number;
  readonly endsAt: number;
  /** Những người đúng được điểm (top N). */
  readonly winners: readonly CorrectView[];
  /** Tổng số người đúng (kể cả ngoài top N). */
  readonly correctCount: number;
}

export interface BotStatusView {
  readonly enabled: boolean;
  readonly commentsPerSecond: number;
  readonly correctRatio: number;
  readonly giftsPerMinute: number;
}

export interface OverlayState {
  readonly serverNow: number;
  readonly phase: PhaseName;
  readonly phaseEndsAt: number | null;
  readonly paused: boolean;
  readonly season: number;
  readonly roundInSeason: number;
  readonly roundsPerSeason: number;
  readonly round: RoundView | null;
  readonly leaderboard: readonly { readonly rank: number; readonly nickname: string; readonly points: number }[];
  readonly giftQueue: readonly { readonly nickname: string; readonly level: LevelNumber; readonly roundsLeft: number }[];
  readonly source: SourceStatusView;
  readonly bot: BotStatusView;
}

export type LiveEvent =
  | { readonly kind: 'correct'; readonly nickname: string; readonly rank: number; readonly points: number; readonly elapsedMs: number }
  | { readonly kind: 'letter'; readonly index: number; readonly char: string }
  | { readonly kind: 'giftQueued'; readonly nickname: string; readonly level: LevelNumber; readonly rounds: number }
  | { readonly kind: 'giftRejected'; readonly nickname: string; readonly reason: 'queueFull' | 'belowTier' }
  | { readonly kind: 'roundEnded'; readonly answer: string; readonly winners: readonly CorrectView[] }
  | { readonly kind: 'seasonReset'; readonly season: number };

export type ServerMessage =
  | { readonly type: 'snapshot'; readonly seq: number; readonly state: OverlayState }
  | { readonly type: 'event'; readonly seq: number; readonly at: number; readonly event: LiveEvent }
  | { readonly type: 'error'; readonly seq: number; readonly message: string }
  /** Cấu hình âm thanh — gửi khi kết nối và mỗi lần đổi. Không tính vào seq của game. */
  | { readonly type: 'audio'; readonly seq: 0; readonly audio: AudioView };

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('command'), command: z.enum(['start', 'pause', 'skipRound', 'resetLeaderboard']) }),
  z.object({ type: z.literal('setConfig'), patch: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('resync') }),
  z.object({ type: z.literal('bot'), settings: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('setAudio'), patch: z.record(z.string(), z.unknown()) }),
  z.object({
    type: z.literal('simulate'),
    event: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('comment'), nickname: z.string().trim().min(1).max(40), text: z.string().max(200) }),
      z.object({
        kind: z.literal('gift'),
        nickname: z.string().trim().min(1).max(40),
        diamondCount: z.number().int().min(1).max(100_000),
        repeatCount: z.number().int().min(1).max(1000).default(1),
      }),
    ]),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;
export type AdminCommand = Extract<ClientMessage, { type: 'command' }>['command'];
