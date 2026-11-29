import { z } from 'zod';
import type { Level, Word, WordBank } from '../game/types.js';

const letters = z.string().regex(/^[a-z]+$/, 'chỉ được chữ a–z thường');

const wordEntrySchema = z.object({
  en: letters.min(2).max(15),
  vi: z.string().trim().min(1),
  level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  alt: z.array(letters).optional(),
  pos: z.string().optional(),
});

export const WordFileSchema = z.object({
  source: z.string().optional(),
  words: z.array(wordEntrySchema).min(1),
});

/** Validate file từ và gom theo level. Ném lỗi liệt kê đủ các dòng sai. */
export function buildWordBank(input: unknown): WordBank {
  const file = WordFileSchema.parse(input);
  const errors: string[] = [];
  const seen = new Set<string>();
  const bank: Record<Level, Word[]> = { 1: [], 2: [], 3: [], 4: [] };

  for (const entry of file.words) {
    if (seen.has(entry.en)) errors.push(`Trùng từ "${entry.en}"`);
    seen.add(entry.en);
    const alt = entry.alt ?? [];
    for (const a of alt) {
      if (a.length !== entry.en.length) errors.push(`"${entry.en}": đáp án phụ "${a}" phải cùng độ dài`);
    }
    bank[entry.level].push({ id: entry.en, en: entry.en, alt, vi: entry.vi, level: entry.level });
  }

  if (errors.length > 0) throw new Error(`File từ không hợp lệ:\n- ${errors.join('\n- ')}`);
  return bank;
}
