import { describe, expect, it } from 'vitest';
import { getArchiveDays, getArchivePuzzle } from '@/lib/archive';
import { allKeys, exampleSource, FORBIDDEN_KEYS, productionLikeSource } from './helpers';

const NOON = new Date('2026-11-25T12:00:00Z');

describe('getArchiveDays', () => {
  it('lists the days that can be played, newest first, with nothing but date and number', async () => {
    // Noon UTC on the 25th: the 26th has started in UTC+14, so its puzzle is out.
    expect(await getArchiveDays(productionLikeSource(), NOON)).toEqual([
      { date: '2026-11-26', puzzleNumber: 3 },
      { date: '2026-11-25', puzzleNumber: 2 },
      { date: '2026-11-24', puzzleNumber: 1 },
    ]);
  });

  it('never hints at a puzzle that is not out yet, even where days never close', async () => {
    const early = new Date('2026-11-25T09:00:00Z');
    for (const source of [productionLikeSource(), exampleSource()]) {
      expect((await getArchiveDays(source, early)).map((d) => d.date)).toEqual([
        '2026-11-25',
        '2026-11-24',
      ]);
    }
  });

  it('drops days as they close, except sample days', async () => {
    const later = new Date('2026-12-04T11:00:00Z');
    const numbers = async (source = productionLikeSource()) =>
      (await getArchiveDays(source, later)).map((d) => d.puzzleNumber);
    expect(await numbers()).toEqual([3]);
    expect(await numbers(exampleSource())).toEqual([3, 2, 1]);
  });
});

describe('getArchivePuzzle', () => {
  it('gives a past puzzle without its answers', async () => {
    const puzzle = await getArchivePuzzle(productionLikeSource(), '2026-11-24', NOON);
    expect(puzzle?.puzzleNumber).toBe(1);
    for (const key of FORBIDDEN_KEYS) expect(allKeys(puzzle).has(key)).toBe(false);
  });

  it.each([
    ['is not out yet', '2026-11-26', '2026-11-25T09:59:59Z'],
    ['has closed', '2026-11-24', '2026-12-02T12:00:00Z'],
    ['has no puzzle', '2026-11-23', '2026-11-25T12:00:00Z'],
    ['is not a date', '../2026-11-24', '2026-11-25T12:00:00Z'],
  ])('gives nothing for a day that %s', async (_why, date, time) => {
    expect(await getArchivePuzzle(productionLikeSource(), date, new Date(time))).toBeNull();
  });
});
