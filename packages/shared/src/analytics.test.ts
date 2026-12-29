import { describe, expect, it } from 'vitest';
import {
  daySeconds,
  eventSeconds,
  markSent,
  retentionDay,
  roundSeconds,
  type SentEvents,
} from './analytics';
import { addDays, openDates } from './dates';
import { chooseLie, newGame, startRound } from './game';
import { GameEventSchema, MAX_EVENT_SECONDS } from './schema';

const DATE = '2027-01-05';

describe('markSent', () => {
  it('lets each event through once a day', () => {
    const first = markSent({}, DATE, 'day_started');
    expect(first).toEqual({ [DATE]: ['day_started'] });
    expect(markSent(first!, DATE, 'day_started')).toBeUndefined();
    expect(markSent(first!, DATE, 'day_finished')).toEqual({
      [DATE]: ['day_started', 'day_finished'],
    });
  });

  it("remembers today when yesterday's tab sends something", () => {
    const today = markSent({}, '2027-01-06', 'day_started')!;
    const both = markSent(today, DATE, 'result_shared')!;
    expect(both).toEqual({ '2027-01-06': ['day_started'], [DATE]: ['result_shared'] });
    expect(markSent(both, '2027-01-06', 'day_started')).toBeUndefined();
  });

  it('keeps only the newest days, and never sends for one it has forgotten', () => {
    let sent: SentEvents = {};
    for (let i = 0; i < 16; i++) sent = markSent(sent, addDays(DATE, i), 'day_started')!;
    expect(Object.keys(sent)).toHaveLength(15);
    expect(markSent(sent, DATE, 'day_started')).toBeUndefined();
  });

  it('remembers every day that can be played at once', () => {
    let sent: SentEvents = {};
    const open = openDates(new Date('2027-01-20T11:00:00Z'));
    for (const date of open.toReversed()) sent = markSent(sent, date, 'archive_started')!;
    expect(Object.keys(sent).sort()).toEqual(open);
  });
});

describe('retentionDay', () => {
  it('is known only 1, 7 and 30 days after the first finish', () => {
    const on = (date: string) => retentionDay('2026-12-29', date);
    expect(['2026-12-30', '2027-01-05', '2027-01-28'].map(on)).toEqual([1, 7, 30]);
    expect(['2026-12-28', '2026-12-29', '2026-12-31', '2027-01-06'].map(on)).toEqual(
      Array(4).fill(undefined),
    );
  });

  it('is unknown without a first finish', () => {
    expect(retentionDay(undefined, DATE)).toBeUndefined();
  });
});

describe('times', () => {
  const played = (n: number, from: number, to: number, state = newGame(DATE, 8)) => {
    const r = chooseLie(startRound(state, n, from), n, 0, to);
    if (!r.ok) throw new Error('locked');
    return r.state;
  };

  it('rounds to seconds and caps a tab left open', () => {
    expect(eventSeconds(1499)).toBe(1);
    expect(eventSeconds(-5)).toBe(0);
    expect(eventSeconds(10 * 3600 * 1000)).toBe(MAX_EVENT_SECONDS);
  });

  it('gives one round, and the day so far', () => {
    const state = played(1, 50_000, 58_000, played(0, 0, 12_000));
    expect([0, 1, 2].map((n) => roundSeconds(state, n))).toEqual([12, 8, undefined]);
    expect(daySeconds(state)).toBe(20);
  });
});

describe('GameEventSchema', () => {
  it('refuses anything that could identify a player, and out-of-range values', () => {
    const ok = { event: 'result_shared', date: DATE };
    expect(GameEventSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, playerId: 'abc' },
      { ...ok, event: 'page_viewed' },
      { event: 'day_finished', date: DATE, score: 6, seconds: 60, firstFinish: true },
      // Any other day count would mark out one player's visits (ADR 0016).
      { event: 'day_started', date: DATE, newPlayer: false, fromShare: false, daysSinceFirst: 3 },
      { event: 'round_answered', date: DATE, round: 0, correct: true },
      { event: 'archive_finished', date: DATE, score: 5, firstFinish: true },
    ]) {
      expect(GameEventSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
