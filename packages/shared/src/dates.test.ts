import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  formatPuzzleDate,
  isDateClosed,
  isDateReleased,
  isValidDateString,
  puzzleNumber,
  LAUNCH_DATE,
  openDates,
  utcDateString,
} from './dates';

describe('isValidDateString', () => {
  it.each(['2026-11-24', '2028-02-29', '2027-12-31'])('accepts %s', (d) => {
    expect(isValidDateString(d)).toBe(true);
  });
  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-1-01', '20261124', '', 'today'])(
    'rejects %s',
    (d) => {
      expect(isValidDateString(d)).toBe(false);
    },
  );
});

describe('isDateReleased', () => {
  // 2026-11-25 starts in UTC+14 at 2026-11-24T10:00:00Z.
  const date = '2026-11-25';

  it('is false one millisecond before the date starts in UTC+14', () => {
    expect(isDateReleased(date, new Date('2026-11-24T09:59:59.999Z'))).toBe(false);
  });

  it('is true at the exact moment the date starts in UTC+14', () => {
    expect(isDateReleased(date, new Date('2026-11-24T10:00:00.000Z'))).toBe(true);
  });

  it('is true for past dates', () => {
    expect(isDateReleased('2020-01-01', new Date('2026-11-24T00:00:00Z'))).toBe(true);
  });

  it('is false for dates days ahead', () => {
    expect(isDateReleased('2026-12-25', new Date('2026-11-24T23:59:59Z'))).toBe(false);
  });

  it('throws on an invalid date', () => {
    expect(() => isDateReleased('2026-02-30', new Date())).toThrow(RangeError);
  });
});

describe('isDateClosed', () => {
  // 2026-11-24 ends in UTC-12 at 2026-11-25T12:00Z, and closes 7 days later.
  const date = '2026-11-24';

  it('is false until the date ended 7 days ago everywhere', () => {
    expect(isDateClosed(date, new Date('2026-11-25T12:00:00Z'))).toBe(false);
    expect(isDateClosed(date, new Date('2026-12-02T11:59:59.999Z'))).toBe(false);
  });

  it('is true from then on', () => {
    expect(isDateClosed(date, new Date('2026-12-02T12:00:00.000Z'))).toBe(true);
  });

  it('keeps the first five puzzles open for now, and no others (ADR 0022)', () => {
    const later = new Date('2027-06-01T12:00:00Z');
    const closed = ['2026-12-28', '2026-12-29', '2027-01-02', '2027-01-03'].map((d) =>
      isDateClosed(d, later),
    );
    expect(closed).toEqual([true, false, false, true]);
  });
});

describe('openDates', () => {
  it('lists the last 7 days, wherever the player is', () => {
    const open = (time: string) => {
      const dates = openDates(new Date(time));
      return [dates[0], dates.at(-1), dates.length];
    };
    expect(open('2026-11-25T05:30:00Z')).toEqual(['2026-11-17', '2026-11-25', 9]);
    // Tomorrow starts at 10:00 UTC, and the oldest day closes at 12:00.
    expect(open('2026-11-25T10:00:00Z')).toEqual(['2026-11-17', '2026-11-26', 10]);
    expect(open('2026-11-25T12:00:00Z')).toEqual(['2026-11-18', '2026-11-26', 9]);
  });

  it('adds the first five puzzles once they are out, each listed once and in order', () => {
    expect(openDates(new Date('2026-12-30T12:00:00Z')).slice(-3)).toEqual([
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ]);
    const dates = openDates(new Date('2027-01-20T12:00:00Z'));
    expect(dates.slice(0, 6)).toEqual([
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-13',
    ]);
    expect(dates).toHaveLength(14);
  });
});

describe('daysBetween', () => {
  it('counts whole days either way, across year ends', () => {
    expect(daysBetween('2026-12-29', '2027-01-05')).toBe(7);
    expect(daysBetween('2027-01-05', '2027-01-05')).toBe(0);
    expect(daysBetween('2027-01-05', '2027-01-04')).toBe(-1);
  });
});

describe('addDays', () => {
  it('goes either way, across month and year ends', () => {
    expect(addDays('2026-12-29', 5)).toBe('2027-01-03');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });
});

describe('formatPuzzleDate', () => {
  it('names the calendar day in any time zone', () => {
    expect(formatPuzzleDate('2026-12-29')).toBe('Tue, Dec 29');
  });
});

describe('puzzleNumber', () => {
  it('is 1 on launch day', () => {
    expect(puzzleNumber('2027-01-15', '2027-01-15')).toBe(1);
  });

  it('counts days since launch', () => {
    expect(puzzleNumber('2027-02-25', '2027-01-15')).toBe(42);
  });

  it('crosses a leap day and year boundary', () => {
    expect(puzzleNumber('2029-01-01', '2027-12-31')).toBe(368);
  });

  it('throws before launch', () => {
    expect(() => puzzleNumber('2027-01-14', '2027-01-15')).toThrow(RangeError);
  });
});

describe('utcDateString', () => {
  it('formats the UTC calendar date', () => {
    expect(utcDateString(new Date('2026-11-24T23:30:00-05:00'))).toBe('2026-11-25');
  });
});

describe('LAUNCH_DATE', () => {
  it('is a real date, and launch day is Fibble #1', () => {
    expect(isValidDateString(LAUNCH_DATE)).toBe(true);
    expect(puzzleNumber(LAUNCH_DATE, LAUNCH_DATE)).toBe(1);
  });
});
