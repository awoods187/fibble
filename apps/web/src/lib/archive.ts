import { isDateReleased, openDates, type PublicPuzzle, toPublicPuzzle } from '@fibble/shared';
import type { ContentSource } from './content';
import { getPlayablePuzzle, json } from './puzzle-service';

export interface ArchiveDay {
  date: string;
  puzzleNumber: number;
}

/** The dates that can be played now, oldest first. Some may have no puzzle. */
async function playableDates(source: ContentSource, now: Date): Promise<string[]> {
  if (!source.allowClosed) return openDates(now);
  return (await source.listDates()).filter((d) => isDateReleased(d, now));
}

/**
 * Every day that can be played now, newest first, today's included. The browser leaves out the
 * player's own today (and later): only it knows their local date.
 */
export async function getArchiveDays(source: ContentSource, now: Date): Promise<ArchiveDay[]> {
  const dates = await playableDates(source, now);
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

/**
 * GET /api/corrections: which open days had a mistake (ADR 0021), so that a browser only has to
 * look at those. Dates and nothing else: what was wrong can give a lie away.
 */
export async function handleCorrections(source: ContentSource, now: Date): Promise<Response> {
  return json({ dates: await source.correctedDates(await playableDates(source, now)) });
}
