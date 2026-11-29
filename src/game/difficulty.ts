import type { GameConfig, GiftTier } from '../shared/config.js';
import type { Rng } from './rng.js';
import type { GiftEntry, GiftReceived, Level, RoundSource } from './types.js';

/** Level của tier cao nhất có minDiamonds <= diamonds; null nếu dưới tier thấp nhất. */
export function levelForDiamonds(diamonds: number, tiers: readonly GiftTier[]): Level | null {
  let result: Level | null = null;
  for (const tier of tiers) {
    if (diamonds >= tier.minDiamonds) result = tier.level;
  }
  return result;
}

export function giftValue(gift: Pick<GiftReceived, 'diamondCount' | 'repeatCount'>, mode: GameConfig['giftValueMode']): number {
  return mode === 'combo' ? gift.diamondCount * Math.max(1, gift.repeatCount) : gift.diamondCount;
}

export function randomLevel(weights: GameConfig['randomLevelWeights'], rng: Rng): Level {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let roll = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i]!;
    if (w > 0 && roll < w) return (i + 1) as Level;
    roll -= w;
  }
  // Sai số dấu phẩy động: trả level cuối có trọng số > 0.
  const last = weights.findLastIndex((w) => w > 0);
  return (last + 1) as Level;
}

export function enqueueGift(
  queue: readonly GiftEntry[],
  entry: GiftEntry,
  max: number,
): { readonly queue: readonly GiftEntry[]; readonly accepted: boolean } {
  if (queue.length >= max) return { queue, accepted: false };
  return { queue: [...queue, entry], accepted: true };
}

/** Lấy level cho câu kế tiếp: quà đầu hàng đợi (giảm roundsLeft), hết quà thì random theo trọng số. */
export function takeNextLevel(
  queue: readonly GiftEntry[],
  weights: GameConfig['randomLevelWeights'],
  rng: Rng,
): { readonly level: Level; readonly source: RoundSource; readonly queue: readonly GiftEntry[] } {
  const [head, ...rest] = queue;
  if (!head) return { level: randomLevel(weights, rng), source: { kind: 'random' }, queue };

  const remaining = head.roundsLeft - 1;
  return {
    level: head.level,
    source: { kind: 'gift', nickname: head.nickname },
    queue: remaining > 0 ? [{ ...head, roundsLeft: remaining }, ...rest] : rest,
  };
}
