export type Level = 1 | 2 | 3 | 4;
export const LEVELS: readonly Level[] = [1, 2, 3, 4];

export interface Word {
  readonly id: string;
  /** Đáp án chính, chỉ a–z. */
  readonly en: string;
  /** Đáp án khác được chấp nhận, cùng độ dài với `en`. */
  readonly alt: readonly string[];
  readonly vi: string;
  readonly level: Level;
}

export type WordBank = Readonly<Record<Level, readonly Word[]>>;

/** Comment đã được adapter chuẩn hoá — game không biết gì về tiktok-live-connector. */
export interface ChatComment {
  readonly msgId: string;
  readonly uniqueId: string;
  readonly nickname: string;
  readonly text: string;
  /** Thời điểm server nhận (ms). Dùng để chấm thứ tự. */
  readonly receivedAt: number;
  /** Thời điểm TikTok ghi trên comment (ms). Chỉ dùng tie-break trong cùng batch. */
  readonly createTime: number;
}

export interface GiftReceived {
  readonly uniqueId: string;
  readonly nickname: string;
  readonly diamondCount: number;
  readonly repeatCount: number;
  readonly receivedAt: number;
}

export interface GiftEntry {
  readonly uniqueId: string;
  readonly nickname: string;
  readonly level: Level;
  readonly roundsLeft: number;
}

export type RoundSource = { readonly kind: 'random' } | { readonly kind: 'gift'; readonly nickname: string };

export interface RevealStep {
  readonly at: number;
  readonly index: number;
}

export interface CorrectAnswer {
  readonly uniqueId: string;
  readonly nickname: string;
  readonly rank: number;
  readonly points: number;
  readonly elapsedMs: number;
  readonly receivedAt: number;
}

export interface LeaderboardEntry {
  readonly uniqueId: string;
  readonly nickname: string;
  readonly points: number;
  readonly lastScoredAt: number;
}
