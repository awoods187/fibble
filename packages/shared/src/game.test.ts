import { describe, expect, it } from 'vitest';
import {
  applyCorrections,
  applyResult,
  chooseLie,
  dayChange,
  displayedStreak,
  emptyStats,
  formatCountdown,
  formatDuration,
  GameStateSchema,
  isFaulty,
  isFinished,
  isLastCard,
  localDateString,
  markTruth,
  msUntilLocalMidnight,
  newCorrection,
  newGame,
  nextRound,
  openedFrom,
  progress,
  previousDate,
  reconcile,
  recordCompletion,
  rescoreDay,
  roundOutcomes,
  roundTimes,
  score,
  skipCard,
  stack,
  startRound,
  StatsSchema,
  type GameState,
  type MarkResult,
  unmarkTruth,
} from './game';
import { roundFingerprint } from './fingerprint';
import type { AnswerResult, LieIndex, PublicRound } from './schema';

const ok = (r: MarkResult): GameState => {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}`);
  return r.state;
};
const result = (round: number, choice: LieIndex, lieIndex: LieIndex): AnswerResult => ({
  round,
  choice,
  correct: choice === lieIndex,
  lieIndex,
  lieNote: 'n',
  truths: ([0, 1, 2] as LieIndex[])
    .filter((i) => i !== lieIndex)
    .map((index) => ({
      index,
      expansion: 'e',
      source: { title: 't', url: 'https://en.wikipedia.org/wiki/T', revisionId: 1 },
    })),
});

describe('round mechanics', () => {
  const game = newGame('2026-11-25', 1);

  it('starts with five fresh rounds and validates as saved JSON', () => {
    expect(game.rounds).toHaveLength(5);
    expect(game.rounds[0]).toEqual({ truths: [], order: [0, 1, 2] });
    expect(GameStateSchema.safeParse(JSON.parse(JSON.stringify(game))).success).toBe(true);
  });

  it('marks and unmarks truths (the truth tray)', () => {
    const a = ok(markTruth(game, 0, 1));
    expect(a.rounds[0]?.truths).toEqual([1]);
    expect(ok(markTruth(a, 0, 1)).rounds[0]?.truths).toEqual([1]); // idempotent
    expect(ok(unmarkTruth(a, 0, 1)).rounds[0]?.truths).toEqual([]);
  });

  it('refuses a third truth: one of these is a fib', () => {
    const two = ok(markTruth(ok(markTruth(game, 0, 0)), 0, 1));
    expect(isLastCard(two.rounds[0]!)).toBe(true);
    expect(markTruth(two, 0, 2)).toEqual({ ok: false, reason: 'last-card' });
  });

  it('skips a card to the back of the stack; truths leave the stack', () => {
    const s = ok(skipCard(game, 0, 0));
    expect(s.rounds[0]?.order).toEqual([1, 2, 0]);
    expect(stack(ok(markTruth(s, 0, 1)).rounds[0]!)).toEqual([2, 0]);
  });

  it('choosing the lie locks the round, even if that card was marked truth', () => {
    const marked = ok(markTruth(game, 0, 2));
    const locked = ok(chooseLie(marked, 0, 2, 5000));
    expect(locked.rounds[0]).toMatchObject({ choice: 2, lockedAt: 5000, truths: [] });
    for (const attempt of [
      markTruth(locked, 0, 0),
      unmarkTruth(locked, 0, 0),
      skipCard(locked, 0, 0),
      chooseLie(locked, 0, 1, 6000),
    ]) {
      expect(attempt).toEqual({ ok: false, reason: 'locked' });
    }
  });

  it('records when a round started, only the first time', () => {
    const s = startRound(startRound(game, 0, 1000), 0, 9999);
    expect(s.rounds[0]?.startedAt).toBe(1000);
  });

  it("stores the server's answer only for the choice that was made", () => {
    const locked = ok(chooseLie(game, 0, 1, 1));
    expect(applyResult(locked, 0, result(1, 1, 1)).rounds[0]?.result?.correct).toBe(true);
    expect(() => applyResult(locked, 0, result(1, 2, 1))).toThrow(/doesn't match/);
    expect(() => applyResult(locked, 0, result(2, 1, 1))).toThrow(/doesn't match/);
  });

  it('moves on only after a revealed round, then to the results', () => {
    expect(nextRound(game).current).toBe(0);
    let s = game;
    for (let n = 0; n < 5; n++) {
      s = startRound(s, n, n * 10_000);
      s = applyResult(
        ok(chooseLie(s, n, 0, n * 10_000 + 4_000)),
        n,
        result(n + 1, 0, n % 2 === 0 ? 0 : 1),
      );
      s = nextRound(s);
    }
    expect(s.current).toBe(5);
    expect(isFinished(s)).toBe(true);
    expect(score(s)).toBe(3);
    expect(roundOutcomes(s)).toEqual([true, false, true, false, true]);
    expect(roundTimes(s)).toEqual([4000, 4000, 4000, 4000, 4000]);
  });
});

describe('archive games (ADR 0022)', () => {
  const game = newGame('2026-11-24', 1);
  const finished = {
    ...game,
    rounds: game.rounds.map((r, i) => ({ ...r, result: result(i + 1, 0, 0) })),
  };

  it('decides whether an unfinished game counts by where it was last opened', () => {
    const past = openedFrom(game, 'archive');
    expect(past.archive).toBe(true);
    expect(GameStateSchema.parse(past)).toEqual(past);
    expect(openedFrom(past, 'today').archive).toBeUndefined();
  });

  it('never changes that for a finished game', () => {
    expect(openedFrom(finished, 'archive').archive).toBeUndefined();
    const past = { ...finished, archive: true as const };
    expect(openedFrom(past, 'today').archive).toBe(true);
  });

  it('says how far a game got', () => {
    const marked = markTruth(game, 0, 1);
    expect(marked.ok && progress(marked.state)).toBe('started');
    expect([undefined, game, finished].map(progress)).toEqual(['new', 'new', 'finished']);
  });
});

describe('streaks and stats', () => {
  it('builds a streak over consecutive days and records the histogram', () => {
    let s = recordCompletion(emptyStats(), '2026-11-25', 5);
    s = recordCompletion(s, '2026-11-26', 3);
    expect(s).toMatchObject({
      played: 2,
      currentStreak: 2,
      maxStreak: 2,
      perfectDays: 1,
      lastCompletedDate: '2026-11-26',
    });
    expect(s.histogram).toEqual([0, 0, 0, 1, 0, 1]);
    expect(StatsSchema.safeParse(s).success).toBe(true);
  });

  it('is idempotent for the same day', () => {
    const s = recordCompletion(emptyStats(), '2026-11-25', 4);
    expect(recordCompletion(s, '2026-11-25', 4)).toBe(s);
  });

  it('resets the streak after a missed day, but keeps the max', () => {
    let s = recordCompletion(emptyStats(), '2026-11-25', 1);
    s = recordCompletion(s, '2026-11-26', 1);
    s = recordCompletion(s, '2026-11-28', 1);
    expect(s).toMatchObject({ currentStreak: 1, maxStreak: 2 });
  });

  it('does not count days without a puzzle as missed (ADR 0019)', () => {
    const s = recordCompletion(emptyStats(), '2027-01-02', 3);
    // No puzzles from January 3 to 5.
    expect(recordCompletion(s, '2027-01-06', 3, '2027-01-02').currentStreak).toBe(2);
    // There was one on the 5th, and the player missed it.
    expect(recordCompletion(s, '2027-01-06', 3, '2027-01-05').currentStreak).toBe(1);
    expect(recordCompletion(s, '2027-01-06', 3).currentStreak).toBe(1);
  });

  it("leaves the streak alone when an older day is finished after today's", () => {
    let s = recordCompletion(emptyStats(), '2026-11-25', 5);
    s = recordCompletion(s, '2026-11-27', 5);
    s = recordCompletion(s, '2026-11-28', 5);
    const late = recordCompletion(s, '2026-11-26', 2);
    expect(late).toMatchObject({ played: 4, currentStreak: 2, lastCompletedDate: '2026-11-28' });
    expect(late.histogram).toEqual([0, 0, 1, 0, 0, 3]);
  });

  it('still shows the streak when the last finished day is ahead of the local date', () => {
    // The server's UTC day was played early, or the player flew west.
    const s = recordCompletion(emptyStats(), '2026-11-26', 2);
    expect(displayedStreak(s, '2026-11-25')).toBe(1);
  });

  it('shows a broken streak as 0 before the next day is played', () => {
    const s = recordCompletion(emptyStats(), '2026-11-25', 2);
    expect(displayedStreak(s, '2026-11-25')).toBe(1);
    expect(displayedStreak(s, '2026-11-26')).toBe(1);
    expect(displayedStreak(s, '2026-11-27')).toBe(0);
  });

  it('counts back across month and year ends', () => {
    expect(previousDate('2026-12-01')).toBe('2026-11-30');
    expect(previousDate('2027-01-01')).toBe('2026-12-31');
  });
});

describe('dayChange: a page left open past midnight', () => {
  const welcome = newGame('2026-11-25', 1);
  const shown = startRound(welcome, 0, 1000);
  const answered: GameState = {
    ...shown,
    current: 4,
    rounds: shown.rounds.map((r, n) => ({ ...r, choice: 0, result: result(n + 1, 0, 0) })),
  };
  const results = nextRound(answered);
  const back = { returning: true, available: true };
  const looking = { returning: false, available: true };

  it('does nothing on the same day, or if the local date went back', () => {
    for (const how of [back, looking]) {
      expect(dayChange(results, '2026-11-25', how)).toBe('stay');
      expect(dayChange(results, '2026-11-24', how)).toBe('stay');
    }
  });

  it('only offers the new day to someone looking at the page', () => {
    for (const game of [welcome, shown, answered, results]) {
      expect(dayChange(game, '2026-11-26', looking)).toBe('offer');
    }
  });

  it('moves a returning player on, unless they can still finish yesterday', () => {
    expect(dayChange(results, '2026-11-26', back)).toBe('reload');
    expect(dayChange(welcome, '2026-11-26', back)).toBe('reload');
    expect(dayChange(shown, '2026-11-26', back)).toBe('offer');
    // Two days on, the server no longer checks its answers.
    expect(dayChange(shown, '2026-11-27', back)).toBe('reload');
  });

  it('keeps a game where cards were only skipped, even back to the first one', () => {
    let s = ok(skipCard(shown, 0, 0));
    expect(dayChange(s, '2026-11-26', back)).toBe('offer');
    s = ok(skipCard(ok(skipCard(s, 0, 1)), 0, 2));
    expect(s.rounds[0]?.order).toEqual([0, 1, 2]);
    expect(dayChange(s, '2026-11-26', back)).toBe('offer');
  });

  it('keeps the last reveal until the results have been seen', () => {
    expect(isFinished(answered)).toBe(true);
    expect(dayChange(answered, '2026-11-26', back)).toBe('offer');
  });

  it("keeps yesterday's game or results when today has no puzzle", () => {
    for (const returning of [true, false]) {
      for (const game of [shown, results]) {
        expect(dayChange(game, '2026-11-26', { returning, available: false })).toBe('stay');
      }
    }
    expect(dayChange(shown, '2026-11-27', { returning: true, available: false })).toBe('reload');
    expect(dayChange(shown, '2026-11-27', { returning: false, available: false })).toBe('stay');
  });
});

describe('local time', () => {
  it("uses the player's local calendar date", () => {
    expect(localDateString(new Date(2026, 10, 25, 23, 59))).toBe('2026-11-25');
    expect(localDateString(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });

  it('counts down to local midnight', () => {
    expect(msUntilLocalMidnight(new Date(2026, 10, 25, 23, 0, 0))).toBe(60 * 60 * 1000);
  });

  it('formats the countdown and durations', () => {
    expect(formatCountdown((3 * 3600 + 4 * 60 + 5) * 1000)).toBe('3h 04m 05s');
    expect(formatCountdown(-5)).toBe('0h 00m 00s');
    expect(formatDuration(65_400)).toBe('1:05');
  });
});

describe('replaced rounds (kill switch)', () => {
  const round = (n: number, text: string): PublicRound => ({
    round: n,
    category: 'History',
    difficulty: 1,
    statements: ['a', 'b', 'c'].map((x) => ({ text: text + x })),
  });
  const before = [1, 2, 3, 4, 5].map((n) => round(n, `old${n}`));
  const swap = (n: number) => before.map((r, i) => (i === n ? round(n + 1, 'new') : r));
  const start = (s: GameState, n: number) => startRound(s, n, 1, roundFingerprint(before[n]!));
  const answered = (s: GameState, n: number) =>
    applyResult(ok(chooseLie(start(s, n), n, 0, 2)), n, result(n + 1, 0, 0));
  const first = answered(newGame('2026-11-24', 1), 0);

  it('fingerprints the cards, in order', () => {
    expect(roundFingerprint(before[0]!)).toMatch(/^[0-9a-f]{8}$/);
    expect(roundFingerprint(round(9, 'old1'))).toBe(roundFingerprint(before[0]!));
    const flipped = { statements: [...before[0]!.statements].reverse() };
    expect(roundFingerprint(flipped)).not.toBe(roundFingerprint(before[0]!));
  });

  it('changes nothing when the rounds are the same, or an unseen round was replaced', () => {
    expect(reconcile(first, before)).toEqual({ state: first, restarted: false });
    expect(reconcile(first, swap(3))).toEqual({ state: first, restarted: false });
  });

  it('restarts an unanswered round, even one locked in but not graded', () => {
    const s = ok(chooseLie(start(nextRound(first), 1), 1, 2, 5));
    const r = reconcile(s, swap(1));
    expect(r.restarted).toBe(true);
    expect(r.state.current).toBe(1);
    expect(r.state.rounds[1]).toEqual({ truths: [], order: [0, 1, 2] });
    expect(score(r.state)).toBe(1);
  });

  it('keeps an answered round and its point, and skips its reveal', () => {
    const r = reconcile(first, swap(0));
    expect(r.restarted).toBe(false);
    expect(r.state.current).toBe(1);
    expect(score(r.state)).toBe(1);
    expect(GameStateSchema.safeParse(r.state).success).toBe(true);
  });
});

describe('corrections (ADR 0021)', () => {
  const round: PublicRound = {
    round: 1,
    category: 'History',
    difficulty: 2,
    statements: [0, 1, 2].map((i) => ({ text: `Card ${i} `.padEnd(90, 'x') })),
  };
  const own = roundFingerprint(round);
  const note = 'Card 2 was true after all.';
  const answered = applyResult(
    ok(chooseLie(startRound(newGame('2026-11-24', 1), 0, 0, own), 0, 0, 1)),
    0,
    result(1, 0, 1),
  ).rounds[0]!;

  it('finds the correction to the cards the player answered, once', () => {
    const correction = { fingerprint: own, note };
    const other = { fingerprint: '00000000', note };
    expect(newCorrection(answered, { ...round, corrections: [other, correction] })).toBe(
      correction,
    );
    expect(newCorrection(answered, { ...round, corrections: [other] })).toBeUndefined();
    expect(newCorrection(answered, round)).toBeUndefined();
    const seen = { ...answered, result: { ...answered.result!, correction: note } };
    expect(newCorrection(seen, { ...round, corrections: [correction] })).toBeUndefined();
    const unanswered = { ...answered, result: undefined };
    expect(newCorrection(unanswered, { ...round, corrections: [correction] })).toBeUndefined();
  });

  it('corrects a newer copy of the game too, but never twice or for another answer', () => {
    const game = { ...newGame('2026-11-24', 1) };
    game.rounds = [answered, ...game.rounds.slice(1)];
    const fixed = { ...result(1, 0, 1), correct: true, correction: note };
    const after = applyCorrections(game, [fixed]);
    expect(after.rounds[0]!.result).toEqual(fixed);
    expect(applyCorrections(after, [{ ...fixed, correction: 'Another note.' }])).toBe(after);
    expect(applyCorrections(game, [{ ...fixed, choice: 2 }])).toBe(game);
    expect(applyCorrections(game, [{ ...fixed, round: 2 }])).toBe(game);
    expect(applyCorrections(game, [])).toBe(game);
  });

  it('calls a round faulty only for its own cards', () => {
    expect(isFaulty({ ...round, corrections: [{ fingerprint: own }] })).toBe(true);
    expect(isFaulty({ ...round, corrections: [{ fingerprint: '00000000', note }] })).toBe(false);
    expect(isFaulty(round)).toBe(false);
  });

  it('moves a finished day to its new score and leaves the streak alone', () => {
    const stats = recordCompletion(emptyStats(), '2026-11-24', 4);
    const after = rescoreDay(stats, 4, 5);
    expect(after).toEqual({ ...stats, perfectDays: 1, histogram: [0, 0, 0, 0, 0, 1] });
    expect(rescoreDay(stats, 4, 4)).toBe(stats);
    // Nothing recorded at that score, for example after storage was cleared.
    expect(rescoreDay(stats, 2, 3)).toBe(stats);
  });
});
