// words.csv (người sửa bằng Excel) → words.json (game đọc). Kiểm tra từng dòng với dữ liệu CEFR gốc.
import type { CefrEntry } from './cefr.js';
import { buildWordBank } from './words.js';

export const WORDS_CSV_COLUMNS = ['en', 'vi', 'level', 'pos', 'alt'] as const;
export const WORDS_SOURCE =
  'CEFR-J Wordlist 1.5 (Tono, TUFS — http://www.cefr-j.org/) + Octanove Vocabulary Profile C1/C2 1.0 (CC BY-SA 4.0). Nghĩa tiếng Việt: CC BY-SA 4.0.';

const POS_NAMES: Record<string, string> = { n: 'noun', v: 'verb', a: 'adjective', adv: 'adverb' };
const LEVEL_NAMES = ['', 'B1', 'B2', 'C1', 'C2'];

export interface WordJsonEntry {
  en: string;
  vi: string;
  level: 1 | 2 | 3 | 4;
  pos: string;
  alt?: string[];
}

export interface WordFile {
  source: string;
  words: WordJsonEntry[];
}

export interface ConvertResult {
  readonly file: WordFile;
  readonly errors: readonly string[];
  readonly counts: Readonly<Record<1 | 2 | 3 | 4, number>>;
}

export function convertWordsCsv(
  rows: readonly Record<string, string>[],
  cefr: ReadonlyMap<string, CefrEntry>,
  minPerLevel: number,
): ConvertResult {
  const errors: string[] = [];
  const words: WordJsonEntry[] = [];
  const seenVi = new Map<string, string>();

  rows.forEach((row, i) => {
    const line = i + 2; // +1 header, +1 vì đếm từ 1
    const en = (row.en ?? '').toLowerCase();
    const where = `dòng ${line} "${en}"`;
    const level = Number(row.level);
    const pos = POS_NAMES[(row.pos ?? '').toLowerCase()];
    const alt = (row.alt ?? '')
      .split(/[|;]/)
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean);

    if (!/^[a-z]+$/.test(en)) return void errors.push(`${where}: chỉ được chữ a–z`);
    if (!row.vi) return void errors.push(`${where}: thiếu nghĩa tiếng Việt`);
    if (row.vi.toLowerCase().includes(en)) errors.push(`${where}: nghĩa tiếng Việt chứa luôn đáp án`);
    const viKey = row.vi.trim().toLowerCase();
    const sameVi = seenVi.get(viKey);
    if (sameVi) errors.push(`${where}: trùng nghĩa "${row.vi}" với "${sameVi}" — người xem không biết đáp án nào`);
    seenVi.set(viKey, en);
    if (level !== 1 && level !== 2 && level !== 3 && level !== 4) return void errors.push(`${where}: level phải là 1–4`);
    if (!pos) return void errors.push(`${where}: pos phải là n, v, a hoặc adv`);

    const entry = cefr.get(en);
    if (!entry) errors.push(`${where}: không có trong danh sách CEFR B1–C2 (hoặc là từ A1/A2)`);
    else if (entry.level !== level) errors.push(`${where}: CEFR ghi ${LEVEL_NAMES[entry.level]} nhưng file ghi ${LEVEL_NAMES[level]}`);

    words.push({ en, vi: row.vi, level, pos, ...(alt.length > 0 ? { alt } : {}) });
  });

  words.sort((a, b) => a.level - b.level || a.en.localeCompare(b.en));
  const file: WordFile = { source: WORDS_SOURCE, words };

  try {
    buildWordBank(file);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 } as Record<1 | 2 | 3 | 4, number>;
  for (const w of words) counts[w.level]++;
  for (const l of [1, 2, 3, 4] as const) {
    if (counts[l] < minPerLevel) errors.push(`${LEVEL_NAMES[l]} chỉ có ${counts[l]} từ (cần ≥ ${minPerLevel})`);
  }

  return { file, errors, counts };
}
