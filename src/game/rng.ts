/** Hàm sinh số ngẫu nhiên trong [0, 1). Game nhận qua tham số để test deterministic. */
export type Rng = () => number;

/** mulberry32 — RNG có seed, dùng cho test và replay. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Số nguyên ngẫu nhiên trong [0, n). */
export function randomInt(n: number, rng: Rng): number {
  return Math.min(n - 1, Math.floor(rng() * n));
}
