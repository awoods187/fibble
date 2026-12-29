import type { Puzzle } from '@fibble/shared';

/**
 * Where puzzles come from. The app depends only on this interface.
 *
 * - FileContentSource reads content-example/ (local dev and tests).
 * - PostgresContentSource reads published days (production).
 *
 * A ContentSource returns full puzzles, answers included. It must only be
 * used on the server; route handlers strip answers before responding.
 */
export interface ContentSource {
  /** The puzzle for a date, or null if there is none. Does not apply date gating. */
  getPuzzle(date: string): Promise<Puzzle | null>;
  /** All dates this source holds, sorted ascending. */
  listDates(): Promise<string[]>;
  /** The last date before `date` that has a puzzle, or null. */
  previousDate(date: string): Promise<string | null>;
  /** The puzzle numbers of those dates that have a puzzle. */
  puzzleNumbers(dates: string[]): Promise<Map<string, number>>;
  /** Those of the dates whose puzzle has had a round corrected (ADR 0021). */
  correctedDates(dates: string[]): Promise<string[]>;
  /** Whether days that have closed (`isDateClosed`) may still be served, as sample days are. */
  readonly allowClosed: boolean;
}
