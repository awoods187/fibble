import { isDateReleased, openDates, type PublicPuzzle, toPublicPuzzle } from '@fibble/shared';
import type { ContentSource } from './content';
import { getPlayablePuzzle } from './puzzle-service';

export interface ArchiveDay {
  date: string;
  puzzleNumber: number;
}

/**
 * Every day that can be played now, newest first, today's included. The browser leaves out the
 * player's own today (and later): only it knows their local date.
 */
export async function getArchiveDays(source: ContentSource, now: Date): Promise<ArchiveDay[]> {
  const dates = source.allowClosed
    ? (await source.listDates()).filter((d) => isDateReleased(d, now))
    : openDates(now);
  const numbers = await source.puzzleNumbers(dates);
  return dates.toReversed().flatMap((date) => {
    const puzzleNumber = numbers.get(date);
    return puzzleNumber === undefined ? [] : [{ date, puzzleNumber }];
  });
}

/** One past puzzle, as public data only (no answers), or null if it can't be played. */
export async function getArchivePuzzle(
  source: ContentSource,
  date: string,
  now: Date,
): Promise<PublicPuzzle | null> {
  const lookup = await getPlayablePuzzle(source, date, now);
  return lookup.ok ? toPublicPuzzle(lookup.puzzle) : null;
}
