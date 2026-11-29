// Tra cấp CEFR của từ từ dữ liệu CEFR-J (A1–B2) + Octanove (C1–C2).
import type { Level } from '../game/types.js';

const LEVEL_OF: Record<string, Level> = { B1: 1, B2: 2, C1: 3, C2: 4 };
const POS = new Set(['noun', 'adjective', 'verb', 'adverb']);

export interface CefrRow {
  readonly headword: string;
  readonly pos: string;
  readonly CEFR: string;
}

export interface CefrEntry {
  readonly level: Level;
  readonly pos: readonly string[];
}

/**
 * Index từ dùng được cho game:
 * - bỏ từ có ở A1/A2 (dù khác từ loại) vì quá dễ;
 * - chỉ từ đơn a–z dài 3–12 chữ, là danh/tính/động/trạng từ;
 * - từ có ở nhiều cấp thì lấy cấp thấp nhất.
 */
export function buildCefrIndex(rows: readonly CefrRow[]): ReadonlyMap<string, CefrEntry> {
  const easy = new Set(rows.filter((r) => r.CEFR === 'A1' || r.CEFR === 'A2').map((r) => r.headword.toLowerCase()));
  const index = new Map<string, { level: Level; pos: string[] }>();

  for (const r of rows) {
    const word = r.headword.toLowerCase();
    const level = LEVEL_OF[r.CEFR];
    if (!level || easy.has(word) || !POS.has(r.pos) || !/^[a-z]{3,12}$/.test(word)) continue;
    const prev = index.get(word);
    if (!prev || level < prev.level) index.set(word, { level, pos: [r.pos] });
    else if (level === prev.level && !prev.pos.includes(r.pos)) prev.pos.push(r.pos);
  }
  return index;
}
