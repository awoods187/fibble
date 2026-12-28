import { describe, expect, it } from 'vitest';
import {
  daySeconds,
  daysSinceFirst,
  eventSeconds,
  markSent,
  roundSeconds,
  type SentEvents,
} from './analytics';
import { chooseLie, newGame, startRound } from './game';
import { GameEventSchema, MAX_EVENT_SECONDS } from './schema';

const DATE = '2027-01-05';

describe('markSent', () => {
  it('lets each event through once a day', () => {
    const first = markSent(undefined, DATE, 'day_started');
    expect(first).toEqual({ date: DATE, keys: ['day_started'] });
    expect(markSent(first, DATE, 'day_started')).toBeUndefined();
    expect(markSent(first, DATE, 'day_finished')?.keys).toEqual(['day_started', 'day_finished']);
  });

  it('starts again the next day, keeping only that day', () => {
    const sent: SentEvents = { date: DATE, keys: ['day_started'] };
    expect(markSent(sent, '2027-01-06', 'day_started')).toEqual({
      date: '2027-01-06',
      keys: ['day_started'],
    });
  });
});

describe('daysSinceFirst', () => {
  it('counts calendar days from the first finish, across months', () => {
    expect(daysSinceFirst(DATE, DATE)).toBe(0);
    expect(daysSinceFirst('2026-12-29', DATE)).toBe(7);
  });

  it('is unknown without a first finish, or if the clock went backwards', () => {
    expect(daysSinceFirst(undefined, DATE)).toBeUndefined();
    expect(daysSinceFirst('2027-01-06', DATE)).toBeUndefined();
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
      { event: 'day_finished', date: DATE, score: 6, seconds: 60 },
      { event: 'round_answered', date: DATE, round: 0, correct: true },
    ]) {
      expect(GameEventSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
