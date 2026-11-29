import type { LeaderboardEntry } from './types.js';

export type Leaderboard = ReadonlyMap<string, LeaderboardEntry>;

export function emptyLeaderboard(): Leaderboard {
  return new Map();
}

interface Score {
  readonly uniqueId: string;
  readonly nickname: string;
  readonly points: number;
  readonly at: number;
}

export function addPoints(board: Leaderboard, score: Score): Leaderboard {
  if (score.points <= 0) return board;
  const prev = board.get(score.uniqueId);
  const next = new Map(board);
  next.set(score.uniqueId, {
    uniqueId: score.uniqueId,
    nickname: score.nickname,
    points: (prev?.points ?? 0) + score.points,
    lastScoredAt: score.at,
  });
  return next;
}

/** Điểm giảm dần; bằng điểm thì ai đạt mức điểm đó trước xếp trên. */
export function rankLeaderboard(board: Leaderboard, size: number): readonly LeaderboardEntry[] {
  return [...board.values()]
    .sort((a, b) => b.points - a.points || a.lastScoredAt - b.lastScoredAt || a.uniqueId.localeCompare(b.uniqueId))
    .slice(0, size);
}
