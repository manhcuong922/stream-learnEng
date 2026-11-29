import { randomInt, type Rng } from './rng.js';
import type { RevealStep } from './types.js';

interface RevealInput {
  readonly length: number;
  readonly shownAt: number;
  readonly durationMs: number;
  readonly minHidden: number;
  /** Tỉ lệ chữ tối đa được lộ (0–1). Mặc định 1 = không giới hạn. */
  readonly maxRatio?: number;
  readonly rng: Rng;
}

/**
 * Lộ min(length - minHidden, floor(length × maxRatio)) chữ, rải đều trong vòng: chữ thứ i lộ ở shownAt + i * duration / (n + 1),
 * nên không chữ nào lộ ngay lúc hiện đề hay lúc hết giờ. Vị trí chọn ngẫu nhiên theo `rng`.
 */
export function buildRevealPlan({ length, shownAt, durationMs, minHidden, maxRatio = 1, rng }: RevealInput): readonly RevealStep[] {
  // +1e-9 để 10 × 0.7 = 6.9999… vẫn ra 7
  const count = Math.max(0, Math.min(length - minHidden, Math.floor(length * maxRatio + 1e-9)));
  if (count === 0) return [];

  const order = shuffledIndexes(length, rng);
  const gap = durationMs / (count + 1);
  return order.slice(0, count).map((index, i) => ({ at: shownAt + Math.round(gap * (i + 1)), index }));
}

export function revealedIndexes(plan: readonly RevealStep[], now: number): readonly number[] {
  return plan.filter((step) => step.at <= now).map((step) => step.index);
}

function shuffledIndexes(length: number, rng: Rng): number[] {
  const result = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) {
    const j = randomInt(i + 1, rng);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
