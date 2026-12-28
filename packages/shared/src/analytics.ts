import { z } from 'zod';
import { daysBetween } from './dates';
import { roundTimes, type GameState } from './game';
import { MAX_EVENT_SECONDS, PuzzleDateSchema } from './schema';

/**
 * Pure helpers for the game's anonymous counts (PRD F13, ADR 0016). Each browser sends an event
 * at most once a day, so counting events counts players, with no player ID needed.
 */

/** Which of a day's events this browser has already sent. Kept in localStorage. */
export const SentEventsSchema = z.strictObject({
  date: PuzzleDateSchema,
  keys: z.array(z.string()),
});
export type SentEvents = z.infer<typeof SentEventsSchema>;

/** Record `key` as sent for `date`. Returns undefined if it was sent already. */
export function markSent(
  sent: SentEvents | undefined,
  date: string,
  key: string,
): SentEvents | undefined {
  const keys = sent?.date === date ? sent.keys : [];
  return keys.includes(key) ? undefined : { date, keys: [...keys, key] };
}

/** Days since the first finished day, for retention; undefined if unknown or in the future. */
export function daysSinceFirst(first: string | undefined, date: string): number | undefined {
  if (first === undefined) return undefined;
  const days = daysBetween(first, date);
  return days >= 0 ? days : undefined;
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
