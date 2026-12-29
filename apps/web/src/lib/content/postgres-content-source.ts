import type { PuzzleStore } from '@fibble/db';
import { isValidDateString, type Puzzle } from '@fibble/shared';
import type { ContentSource } from './content-source';

/**
 * Reads published days from Postgres (ADR 0012). The app connects as `fibble_reader`,
 * which can only SELECT, and the nightly job publishes today through today + 3, so the
 * date gate (not this class) decides what players see.
 */
export class PostgresContentSource implements ContentSource {
  readonly allowClosed = false;

  constructor(private readonly store: PuzzleStore) {}

  async getPuzzle(date: string): Promise<Puzzle | null> {
    // Validate before querying, as the file source does before touching the filesystem.
    if (!isValidDateString(date)) return null;
    return this.store.getPuzzle(date);
  }

  listDates(): Promise<string[]> {
    return this.store.listDates();
  }

  async previousDate(date: string): Promise<string | null> {
    return isValidDateString(date) ? this.store.previousDate(date) : null;
  }

  puzzleNumbers(dates: string[]): Promise<Map<string, number>> {
    return this.store.puzzleNumbers(dates);
  }
  correctedDates(dates: string[]): Promise<string[]> {
    return this.store.correctedDates(dates);
  }
}
