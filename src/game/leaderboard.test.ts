import { describe, expect, test } from 'vitest';
import { addPoints, emptyLeaderboard, rankLeaderboard } from './leaderboard.js';

describe('leaderboard', () => {
  test('adds points and accumulates for the same uniqueId', () => {
    let board = emptyLeaderboard();
    board = addPoints(board, { uniqueId: 'a', nickname: 'An', points: 3, at: 100 });
    board = addPoints(board, { uniqueId: 'a', nickname: 'An', points: 2, at: 200 });

    expect(rankLeaderboard(board, 10)).toEqual([{ uniqueId: 'a', nickname: 'An', points: 5, lastScoredAt: 200 }]);
  });

  test('keeps latest nickname for display but keys by uniqueId', () => {
    let board = emptyLeaderboard();
    board = addPoints(board, { uniqueId: 'a', nickname: 'Old', points: 1, at: 100 });
    board = addPoints(board, { uniqueId: 'a', nickname: 'New', points: 1, at: 200 });

    expect(rankLeaderboard(board, 10)[0]?.nickname).toBe('New');
  });

  test('sorts by points desc, then by who reached the score first', () => {
    let board = emptyLeaderboard();
    board = addPoints(board, { uniqueId: 'late', nickname: 'L', points: 3, at: 300 });
    board = addPoints(board, { uniqueId: 'early', nickname: 'E', points: 3, at: 100 });
    board = addPoints(board, { uniqueId: 'top', nickname: 'T', points: 5, at: 400 });

    expect(rankLeaderboard(board, 10).map((e) => e.uniqueId)).toEqual(['top', 'early', 'late']);
  });

  test('limits to the requested size', () => {
    let board = emptyLeaderboard();
    for (let i = 0; i < 5; i++) board = addPoints(board, { uniqueId: `u${i}`, nickname: `u${i}`, points: i + 1, at: i });

    expect(rankLeaderboard(board, 2).map((e) => e.uniqueId)).toEqual(['u4', 'u3']);
  });

  test('does not mutate the previous board', () => {
    const before = emptyLeaderboard();
    addPoints(before, { uniqueId: 'a', nickname: 'A', points: 1, at: 1 });

    expect(rankLeaderboard(before, 10)).toEqual([]);
  });

  test('ignores zero points', () => {
    const board = addPoints(emptyLeaderboard(), { uniqueId: 'a', nickname: 'A', points: 0, at: 1 });

    expect(rankLeaderboard(board, 10)).toEqual([]);
  });
});
