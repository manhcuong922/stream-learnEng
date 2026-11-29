import type { GameConfig } from '../shared/config.js';
import type { Word } from './types.js';

const COMBINING_MARKS = /[̀-ͯ]/g;
const NON_LETTERS = /[^a-z]+/g;

/** lowercase → bỏ dấu → mọi ký tự không phải a–z thành khoảng trắng → tách từ. */
export function tokenize(text: string): readonly string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(NON_LETTERS, ' ')
    .split(' ')
    .filter((t) => t.length > 0);
}

type AnswerOptions = Pick<GameConfig, 'answerMatch' | 'answerMaxTokens'>;

export function isCorrect(text: string, word: Pick<Word, 'en' | 'alt'>, options: AnswerOptions): boolean {
  const tokens = tokenize(text);
  if (tokens.length === 0 || tokens.length > options.answerMaxTokens) return false;

  const accepted = new Set([word.en, ...word.alt]);
  if (options.answerMatch === 'exact') {
    return tokens.length === 1 && accepted.has(tokens[0]!);
  }
  return tokens.some((t) => accepted.has(t));
}
