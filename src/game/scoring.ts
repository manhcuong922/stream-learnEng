import type { GameConfig } from '../shared/config.js';
import { isCorrect } from './answer.js';
import type { ChatComment, CorrectAnswer, Word } from './types.js';

/**
 * Thứ tự chấm: receivedAt tại server; TikTok đẩy comment theo batch nên trong cùng batch
 * tie-break bằng createTime TikTok gửi kèm, cuối cùng là msgId để luôn ổn định.
 */
export function orderComments(comments: readonly ChatComment[]): readonly ChatComment[] {
  return [...comments].sort(
    (a, b) => a.receivedAt - b.receivedAt || a.createTime - b.createTime || a.msgId.localeCompare(b.msgId),
  );
}

interface ScorableRound {
  readonly word: Pick<Word, 'en' | 'alt'>;
  readonly shownAt: number;
  readonly endsAt: number;
  readonly correct: readonly CorrectAnswer[];
}

type ScoringOptions = Pick<GameConfig, 'answerMatch' | 'answerMaxTokens' | 'pointsByRank'>;

export function scoreComments(
  round: ScorableRound,
  comments: readonly ChatComment[],
  options: ScoringOptions,
): { readonly correct: readonly CorrectAnswer[]; readonly newAnswers: readonly CorrectAnswer[] } {
  const answered = new Set(round.correct.map((a) => a.uniqueId));
  const newAnswers: CorrectAnswer[] = [];

  for (const comment of orderComments(comments)) {
    if (comment.receivedAt < round.shownAt || comment.receivedAt >= round.endsAt) continue;
    if (answered.has(comment.uniqueId)) continue;
    if (!isCorrect(comment.text, round.word, options)) continue;

    const rank = round.correct.length + newAnswers.length + 1;
    answered.add(comment.uniqueId);
    newAnswers.push({
      uniqueId: comment.uniqueId,
      nickname: comment.nickname,
      rank,
      points: options.pointsByRank[rank - 1] ?? 0,
      elapsedMs: comment.receivedAt - round.shownAt,
      receivedAt: comment.receivedAt,
    });
  }

  return { correct: newAnswers.length > 0 ? [...round.correct, ...newAnswers] : round.correct, newAnswers };
}
