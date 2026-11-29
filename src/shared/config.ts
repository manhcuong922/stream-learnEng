import { z } from 'zod';

const seconds = (min: number, max: number) => z.number().int().min(min).max(max);
const level = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

const giftTierSchema = z.object({
  minDiamonds: z.number().int().min(1),
  level,
});

export const GameConfigSchema = z
  .object({
    roundSeconds: seconds(3, 300).default(15),
    countdownSeconds: seconds(0, 30).default(3),
    resultSeconds: seconds(1, 60).default(6),
    intermissionSeconds: seconds(0, 60).default(2),
    pointsByRank: z.array(z.number().int().min(0)).min(1).max(50).default(() => [3, 2, 1]),
    roundsPerSeason: z.number().int().min(1).max(10_000).default(20),
    seasonEndSeconds: seconds(1, 120).default(10),
    minHiddenLetters: z.number().int().min(0).max(20).default(1),
    maxRevealRatio: z.number().min(0).max(1).default(0.6),
    answerMatch: z.enum(['exact', 'token']).default('token'),
    answerMaxTokens: z.number().int().min(1).max(20).default(2),
    giftTiers: z
      .array(giftTierSchema)
      .min(1)
      .refine((tiers) => tiers.every((t, i) => i === 0 || t.minDiamonds > tiers[i - 1]!.minDiamonds), {
        message: 'giftTiers phải sắp xếp minDiamonds tăng dần, không trùng',
      })
      .default(() => [
        { minDiamonds: 1, level: 1 as const },
        { minDiamonds: 5, level: 2 as const },
        { minDiamonds: 30, level: 3 as const },
        { minDiamonds: 100, level: 4 as const },
      ]),
    giftRoundsPerGift: z.number().int().min(1).max(100).default(3),
    giftValueMode: z.enum(['combo', 'single']).default('combo'),
    giftQueueMax: z.number().int().min(1).max(1000).default(30),
    randomLevelWeights: z
      .tuple([z.number().min(0), z.number().min(0), z.number().min(0), z.number().min(0)])
      .refine((w) => w.some((x) => x > 0), { message: 'randomLevelWeights phải có ít nhất 1 giá trị > 0' })
      .default(() => [4, 3, 2, 1] as [number, number, number, number]),
    noRepeatWindow: z.number().int().min(0).max(10_000).default(50),
    leaderboardSize: z.number().int().min(1).max(100).default(10),
  })
  .strict();

type MutableGameConfig = z.output<typeof GameConfigSchema>;

type DeepReadonly<T> = T extends readonly (infer U)[]
  ? T extends readonly [unknown, ...unknown[]]
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

export type GameConfig = DeepReadonly<MutableGameConfig>;
export type GiftTier = GameConfig['giftTiers'][number];

export function parseGameConfig(input: unknown): GameConfig {
  return GameConfigSchema.parse(input);
}

/** Áp patch lên config hiện tại; ném lỗi (không đổi gì) nếu kết quả không hợp lệ. */
export function mergeGameConfig(current: GameConfig, patch: unknown): GameConfig {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw new TypeError('Config patch phải là object');
  }
  return parseGameConfig({ ...current, ...patch });
}

export const DEFAULT_GAME_CONFIG: GameConfig = parseGameConfig({});
