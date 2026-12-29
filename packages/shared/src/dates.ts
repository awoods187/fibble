/**
 * Date gating. A puzzle date is released once that calendar day has started
 * anywhere on Earth, i.e. at 00:00 in UTC+14 (Kiribati, Line Islands).
 * See PRD section 3 ("Reset") and section 6 ("API surface").
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Earliest time zone on Earth, in hours ahead of UTC. */
export const EARLIEST_UTC_OFFSET_HOURS = 14;
/** Latest time zone on Earth, in hours behind UTC. */
export const LATEST_UTC_OFFSET_HOURS = 12;

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export function isValidDateString(date: string): boolean {
  const m = DATE_RE.exec(date);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** Milliseconds since epoch for 00:00 UTC on the given date. Throws on bad input. */
export function utcMidnight(date: string): number {
  if (!isValidDateString(date)) throw new RangeError(`Invalid puzzle date: ${date}`);
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, mo - 1, d);
}

/** True only once `date` has started in UTC+14. */
export function isDateReleased(date: string, now: Date): boolean {
  return now.getTime() >= utcMidnight(date) - EARLIEST_UTC_OFFSET_HOURS * HOUR_MS;
}

/**
 * Launch day: Fibble #1 (private launch, 2026-12-29). Puzzle numbers count from here and no
 * day before it can be built. Change it only before anything is public: it renumbers every day.
 */
export const LAUNCH_DATE = '2026-12-29';

/** How many days a puzzle can still be played after its own: the free archive (PRD F17). */
export const ARCHIVE_DAYS = 7;

/**
 * TEMPORARY (ADR 0022): the first five puzzles stay open past their 7 days, so the archive isn't
 * empty while no new ones are being made. Delete this, and its uses here, once they are again.
 */
const KEPT_OPEN = { from: LAUNCH_DATE, to: '2027-01-02' };

/**
 * True once `date` can't be played any more: it ended everywhere on Earth (end of day in UTC-12)
 * more than ARCHIVE_DAYS ago. The API refuses closed dates.
 */
export function isDateClosed(date: string, now: Date): boolean {
  if (date >= KEPT_OPEN.from && date <= KEPT_OPEN.to) return false;
  const endEverywhere = utcMidnight(date) + DAY_MS + LATEST_UTC_OFFSET_HOURS * HOUR_MS;
  return now.getTime() >= endEverywhere + ARCHIVE_DAYS * DAY_MS;
}

/** The date `days` after another; negative goes back. */
export const addDays = (date: string, days: number): string =>
  utcDateString(new Date(utcMidnight(date) + days * DAY_MS));

/** Every date that can be played somewhere now, oldest first, whether or not it has a puzzle. */
export function openDates(now: Date): string[] {
  const today = utcDateString(now);
  const range = (from: string, to: string) =>
    Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
  // By UTC's date: the oldest closes last in UTC-12, and tomorrow is already out in UTC+14.
  const recent = range(addDays(today, -ARCHIVE_DAYS - 1), addDays(today, 1));
  return [...new Set([...range(KEPT_OPEN.from, KEPT_OPEN.to), ...recent])]
    .filter((date) => isDateReleased(date, now) && !isDateClosed(date, now))
    .sort();
}

/** Whole days from one date to another; negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcMidnight(to) - utcMidnight(from)) / DAY_MS);
}

/** Puzzle number: launch day is Fibble #1. Throws for dates before launch. */
export function puzzleNumber(date: string, launchDate: string): number {
  const days = daysBetween(launchDate, date);
  if (days < 0) throw new RangeError(`${date} is before launch date ${launchDate}`);
  return days + 1;
}

/** The current calendar date in UTC as YYYY-MM-DD. */
export function utcDateString(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** A puzzle's date as people read it: "Tue, Dec 29". */
export const formatPuzzleDate = (date: string): string =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utcMidnight(date));
