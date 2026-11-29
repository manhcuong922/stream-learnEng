import { randomInt, type Rng } from './rng.js';
import { LEVELS, type Level, type Word, type WordBank } from './types.js';

/** Chọn từ theo level, tránh từ trong `recentIds`; level rỗng thì lấy level gần nhất có từ. */
export function pickWord(bank: WordBank, level: Level, recentIds: readonly string[], rng: Rng): Word {
  const words = bank[nearestLevelWithWords(bank, level)];
  const recent = new Set(recentIds);
  const fresh = words.filter((w) => !recent.has(w.id));
  const pool = fresh.length > 0 ? fresh : words;
  return pool[randomInt(pool.length, rng)]!;
}

function nearestLevelWithWords(bank: WordBank, level: Level): Level {
  const byDistance = [...LEVELS].sort((a, b) => Math.abs(a - level) - Math.abs(b - level) || b - a);
  const found = byDistance.find((l) => bank[l].length > 0);
  if (found === undefined) throw new Error('Word bank is empty');
  return found;
}
