import { rankLeaderboard } from '../game/leaderboard.js';
import type { GameState, Notice, Round } from '../game/reducer.js';
import type { CorrectAnswer } from '../game/types.js';
import type { BotStatusView, CorrectView, LiveEvent, OverlayState, RoundView, SourceStatusView } from '../shared/protocol.js';

const BOT_OFF: BotStatusView = { enabled: false, commentsPerSecond: 0, correctRatio: 0, giftsPerMinute: 0 };

const GIFT_QUEUE_PREVIEW = 5;

export function toOverlayState(state: GameState, source: SourceStatusView, now: number, bot: BotStatusView = BOT_OFF): OverlayState {
  const { phase } = state;
  return {
    serverNow: now,
    phase: phase.name,
    phaseEndsAt: phase.name === 'idle' ? null : phase.endsAt,
    paused: state.paused,
    season: state.season,
    roundInSeason: state.roundInSeason,
    roundsPerSeason: state.config.roundsPerSeason,
    round: state.round && phase.name !== 'idle' ? toRoundView(state.round, phase.name, state.config.pointsByRank.length) : null,
    leaderboard: rankLeaderboard(state.leaderboard, state.config.leaderboardSize).map((e, i) => ({
      rank: i + 1,
      nickname: e.nickname,
      points: e.points,
    })),
    giftQueue: state.giftQueue.slice(0, GIFT_QUEUE_PREVIEW).map((g) => ({ nickname: g.nickname, level: g.level, roundsLeft: g.roundsLeft })),
    source,
    bot,
  };
}

function toRoundView(round: Round, phase: GameState['phase']['name'], topN: number): RoundView {
  const shown = phase !== 'countdown';
  const finished = phase === 'result' || phase === 'intermission' || phase === 'seasonEnd';
  const revealed = new Set(round.plan.slice(0, round.revealedCount).map((s) => s.index));
  const chars = [...round.word.en];

  return {
    number: round.number,
    level: round.level,
    giftBy: round.source.kind === 'gift' ? round.source.nickname : null,
    prompt: shown ? round.word.vi : null,
    letters: !shown ? [] : chars.map((ch, i) => (finished || revealed.has(i) ? ch : null)),
    answer: finished ? round.word.en : null,
    shownAt: round.shownAt,
    endsAt: round.endsAt,
    winners: round.correct.filter((a) => a.rank <= topN).map(toCorrectView),
    correctCount: round.correct.length,
  };
}

function toCorrectView(a: CorrectAnswer): CorrectView {
  return { nickname: a.nickname, rank: a.rank, points: a.points, elapsedMs: a.elapsedMs };
}

/** Notice → event gọn cho overlay animate. phaseChanged trả null vì đã có snapshot. */
export function toLiveEvent(notice: Notice): LiveEvent | null {
  switch (notice.kind) {
    case 'phaseChanged':
      return null;
    case 'letterRevealed':
      return { kind: 'letter', index: notice.index, char: notice.char };
    case 'correctAnswer':
      return { kind: 'correct', ...toCorrectView(notice.answer) };
    case 'giftQueued':
      return { kind: 'giftQueued', nickname: notice.nickname, level: notice.level, rounds: notice.rounds };
    case 'giftRejected':
      return { kind: 'giftRejected', nickname: notice.nickname, reason: notice.reason };
    case 'roundEnded':
      return { kind: 'roundEnded', answer: notice.word.en, winners: notice.winners.filter((w) => w.points > 0).map(toCorrectView) };
    case 'seasonReset':
      return { kind: 'seasonReset', season: notice.season };
  }
}
