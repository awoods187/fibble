import { z } from 'zod';
import { daysBetween } from './dates';
import { roundTimes, type GameState } from './game';
import { MAX_EVENT_SECONDS, PuzzleDateSchema, RETENTION_DAYS, type RetentionDay } from './schema';

/**
 * Pure helpers for the game's anonymous counts (PRD F13, ADR 0016). Each browser sends an event
 * at most once a day, so counting events counts players, with no player ID needed.
 */

/**
 * Which events this browser has already sent, by puzzle date. Kept in localStorage. Several days
 * are kept because yesterday's tab can still be open, and must not make today count twice.
 */
export const SentEventsSchema = z.record(PuzzleDateSchema, z.array(z.string()));
export type SentEvents = z.infer<typeof SentEventsSchema>;

const SENT_DAYS_KEPT = 3;

/** Record `key` as sent for `date`. Returns undefined if it was already, or is too old to know. */
export function markSent(sent: SentEvents, date: string, key: string): SentEvents | undefined {
  const keys = sent[date] ?? [];
  if (keys.includes(key)) return undefined;
  const all = { ...sent, [date]: [...keys, key] };
  const kept = Object.entries(all)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-SENT_DAYS_KEPT);
  return kept.some(([d]) => d === date) ? Object.fromEntries(kept) : undefined;
}

/** 1, 7 or 30 if the first finished day was exactly that long ago; otherwise undefined. */
export function retentionDay(first: string | undefined, date: string): RetentionDay | undefined {
  if (first === undefined) return undefined;
  const days = daysBetween(first, date);
  return RETENTION_DAYS.find((d) => d === days);
}

/** Milliseconds as whole seconds, capped: past an hour the tab was just left open. */
export const eventSeconds = (ms: number) =>
  Math.min(MAX_EVENT_SECONDS, Math.max(0, Math.round(ms / 1000)));

/** Time spent on one round (0-4), or undefined if it isn't known. */
export function roundSeconds(state: GameState, n: number): number | undefined {
  const ms = roundTimes(state)[n];
  return ms === undefined ? undefined : eventSeconds(ms);
}

/** Time spent on all the rounds together. */
export const daySeconds = (state: GameState) =>
  eventSeconds(roundTimes(state).reduce<number>((a, t) => a + (t ?? 0), 0));
