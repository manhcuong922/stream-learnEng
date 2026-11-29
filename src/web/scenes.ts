// Cảnh mẫu để xem/test overlay không cần server: /overlay?mock=<tên cảnh>
import type { LiveEvent, OverlayState, RoundView } from '../shared/protocol.js';

export interface Scene {
  readonly state: OverlayState;
  /** Event phát lại sau khi render (vd toast quà). */
  readonly events?: readonly LiveEvent[];
  readonly disconnected?: boolean;
  /** Hiện ô YouTube giả (kiểm tra bố cục, không tải YouTube thật). */
  readonly youtube?: boolean;
}

const base = (now: number): OverlayState => ({
  serverNow: now,
  phase: 'revealing',
  phaseEndsAt: now + 9400,
  paused: false,
  season: 2,
  roundInSeason: 7,
  roundsPerSeason: 20,
  round: null,
  leaderboard: [
    { rank: 1, nickname: 'Lan 🌸', points: 21 },
    { rank: 2, nickname: 'Minh', points: 17 },
    { rank: 3, nickname: 'Hùng', points: 12 },
    { rank: 4, nickname: 'Mai', points: 9 },
    { rank: 5, nickname: 'Tuấn', points: 6 },
    { rank: 6, nickname: 'Linh', points: 5 },
    { rank: 7, nickname: 'Khoa', points: 3 },
    { rank: 8, nickname: 'Trang', points: 2 },
  ],
  giftQueue: [{ nickname: 'Minh', level: 4, roundsLeft: 2 }],
  source: { kind: 'connected', roomId: '1' },
  bot: { enabled: false, commentsPerSecond: 0, correctRatio: 0, giftsPerMinute: 0 },
});

const round = (now: number, patch: Partial<RoundView> = {}): RoundView => ({
  number: 47,
  level: 3,
  giftBy: null,
  prompt: 'mong manh, dễ vỡ',
  letters: ['f', null, null, 'g', null, null, 'e'],
  answer: null,
  shownAt: now - 5600,
  endsAt: now + 9400,
  winners: [],
  correctCount: 0,
  ...patch,
});

const winners = [
  { nickname: 'Lan 🌸', rank: 1, points: 3, elapsedMs: 4200 },
  { nickname: 'Minh', rank: 2, points: 2, elapsedMs: 5100 },
  { nickname: 'Hùng', rank: 3, points: 1, elapsedMs: 6800 },
];

export const SCENES: Record<string, (now: number) => Scene> = {
  idle: (now) => ({ state: { ...base(now), phase: 'idle', phaseEndsAt: null, paused: true } }),
  countdown: (now) => ({
    state: { ...base(now), phase: 'countdown', phaseEndsAt: now + 2400, round: round(now, { prompt: null, letters: [], giftBy: 'Minh', level: 4 }) },
  }),
  revealing: (now) => ({ state: { ...base(now), round: round(now) } }),
  'revealing-winners': (now) => ({ state: { ...base(now), round: round(now, { winners, correctCount: 5 }) } }),
  urgent: (now) => ({ state: { ...base(now), phaseEndsAt: now + 2500, round: round(now, { endsAt: now + 2500, winners: winners.slice(0, 1), correctCount: 1 }) } }),
  result: (now) => ({
    state: {
      ...base(now),
      phase: 'result',
      phaseEndsAt: now + 4000,
      round: round(now, { letters: [...'fragile'], answer: 'fragile', winners, correctCount: 5 }),
    },
  }),
  'result-nobody': (now) => ({
    state: { ...base(now), phase: 'result', phaseEndsAt: now + 4000, round: round(now, { letters: [...'fragile'], answer: 'fragile' }) },
  }),
  'season-end': (now) => ({ state: { ...base(now), phase: 'seasonEnd', phaseEndsAt: now + 8000, roundInSeason: 20, round: null } }),
  'long-names': (now) => ({
    state: {
      ...base(now),
      leaderboard: [
        { rank: 1, nickname: '🌸🌸 Nguyễn Thị Phương Thảo Siêu Cấp Vip Pro 🌸🌸', points: 999 },
        { rank: 2, nickname: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', points: 88 },
        { rank: 3, nickname: 'Trần Văn Bình', points: 7 },
      ],
      giftQueue: [{ nickname: 'Một Cái Tên Rất Rất Dài Để Kiểm Tra Tràn Chữ 🎁🎁🎁', level: 4, roundsLeft: 3 }],
      round: round(now, {
        level: 4,
        giftBy: 'Một Cái Tên Rất Rất Dài Để Kiểm Tra Tràn Chữ 🎁🎁🎁',
        prompt: 'sự xem xét kỹ lưỡng, tỉ mỉ từng chi tiết nhỏ nhất của vấn đề',
        letters: ['c', null, 'm', null, null, null, 'h', null, null, 's', null, null, 'l', null, null],
        winners: [
          { nickname: '🌸🌸 Nguyễn Thị Phương Thảo Siêu Cấp Vip Pro 🌸🌸', rank: 1, points: 3, elapsedMs: 12345 },
          { nickname: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', rank: 2, points: 2, elapsedMs: 13000 },
        ],
        correctCount: 2,
      }),
    },
  }),
  gift: (now) => ({
    state: { ...base(now), round: round(now) },
    events: [{ kind: 'giftQueued', nickname: 'Minh', level: 4, rounds: 3 }],
  }),
  disconnected: (now) => ({ state: { ...base(now), round: round(now) }, disconnected: true }),
  youtube: (now) => ({ state: { ...base(now), round: round(now, { winners, correctCount: 3 }) }, youtube: true }),
};
