import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { orderComments, scoreComments } from './scoring.js';
import type { ChatComment } from './types.js';

let seq = 0;
const c = (uniqueId: string, text: string, receivedAt: number, createTime = receivedAt): ChatComment => ({
  msgId: `m${String(++seq).padStart(5, '0')}`,
  uniqueId,
  nickname: uniqueId.toUpperCase(),
  text,
  receivedAt,
  createTime,
});

const round = { word: { en: 'hot', alt: [] }, shownAt: 1000, endsAt: 16000, correct: [] };
const opts = { answerMatch: 'token', answerMaxTokens: 2, pointsByRank: [3, 2, 1] } as const;

describe('orderComments', () => {
  test('orders by receivedAt, then TikTok createTime, then msgId', () => {
    const a = c('a', 'x', 2000, 1500);
    const b = c('b', 'x', 2000, 1400);
    const d = c('d', 'x', 1999, 1900);

    expect(orderComments([a, b, d]).map((x) => x.uniqueId)).toEqual(['d', 'b', 'a']);
  });
});

describe('scoreComments', () => {
  test('ranks correct answers in arrival order and assigns pointsByRank', () => {
    const result = scoreComments(round, [c('a', 'hot', 3000), c('b', 'HOT', 3500), c('x', 'cold', 3600)], opts);

    expect(result.newAnswers.map((x) => [x.uniqueId, x.rank, x.points, x.elapsedMs])).toEqual([
      ['a', 1, 3, 2000],
      ['b', 2, 2, 2500],
    ]);
  });

  test('answers beyond the top N are recorded with 0 points', () => {
    const comments = ['a', 'b', 'c', 'd'].map((u, i) => c(u, 'hot', 2000 + i));

    const result = scoreComments(round, comments, opts);

    expect(result.newAnswers.map((x) => x.points)).toEqual([3, 2, 1, 0]);
  });

  test('ignores comments received before the word was shown or after deadline', () => {
    const result = scoreComments(round, [c('early', 'hot', 999), c('late', 'hot', 16000), c('ok', 'hot', 15999)], opts);

    expect(result.newAnswers.map((x) => x.uniqueId)).toEqual(['ok']);
  });

  test('counts each user once per round, but a wrong guess does not block a later right one', () => {
    const first = scoreComments(round, [c('a', 'cold', 2000), c('a', 'hot', 2100), c('a', 'hot', 2200)], opts);
    const second = scoreComments({ ...round, correct: first.correct }, [c('a', 'hot', 3000)], opts);

    expect(first.newAnswers).toHaveLength(1);
    expect(second.newAnswers).toHaveLength(0);
  });

  test('ties inside one batch are broken by TikTok createTime', () => {
    const result = scoreComments(round, [c('slow', 'hot', 5000, 4800), c('fast', 'hot', 5000, 4200)], opts);

    expect(result.newAnswers.map((x) => x.uniqueId)).toEqual(['fast', 'slow']);
  });

  test('continues ranking from answers already accepted earlier in the round', () => {
    const first = scoreComments(round, [c('a', 'hot', 2000)], opts);
    const second = scoreComments({ ...round, correct: first.correct }, [c('b', 'hot', 3000)], opts);

    expect(second.newAnswers[0]).toMatchObject({ uniqueId: 'b', rank: 2, points: 2 });
  });

  test('property: points per round never exceed sum(pointsByRank), users unique, ranks consecutive', () => {
    const commentArb = fc.record({
      user: fc.constantFrom('u1', 'u2', 'u3', 'u4', 'u5', 'u6'),
      text: fc.constantFrom('hot', 'HOT!', 'cold', 'hot nha', 'a b hot', ''),
      receivedAt: fc.integer({ min: 0, max: 20000 }),
    });

    fc.assert(
      fc.property(fc.array(fc.array(commentArb, { maxLength: 20 }), { maxLength: 5 }), (batches) => {
        let correct = round.correct as readonly ReturnType<typeof scoreComments>['correct'][number][];
        for (const batch of batches) {
          correct = scoreComments(
            { ...round, correct },
            batch.map((x) => c(x.user, x.text, x.receivedAt)),
            opts,
          ).correct;
        }
        const total = correct.reduce((s, x) => s + x.points, 0);
        expect(total).toBeLessThanOrEqual(6);
        expect(new Set(correct.map((x) => x.uniqueId)).size).toBe(correct.length);
        expect(correct.map((x) => x.rank)).toEqual(correct.map((_, i) => i + 1));
      }),
    );
  });
});
