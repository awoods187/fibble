import type { Puzzle } from '@fibble/shared';
import { type ContentSource, EXAMPLE_CONTENT_DIR } from '@/lib/content';
import { FileContentSource } from '@/lib/content/file-content-source';

/** The sample days, closing as real ones do in production. */
export const productionLikeSource = () => new FileContentSource(EXAMPLE_CONTENT_DIR, false);
export const exampleSource = () => new FileContentSource(EXAMPLE_CONTENT_DIR, true);

/** A sample day served as if it were a real one, since samples are never counted. */
export const realSource = (): ContentSource => ({
  allowClosed: false,
  listDates: () => productionLikeSource().listDates(),
  puzzleNumbers: (dates) => productionLikeSource().puzzleNumbers(dates),
  correctedDates: (dates) => productionLikeSource().correctedDates(dates),
  previousDate: (date) => productionLikeSource().previousDate(date),
  getPuzzle: async (date) => {
    const puzzle = await productionLikeSource().getPuzzle(date);
    return puzzle && ({ ...puzzle, sample: undefined } as Puzzle);
  },
});

/** Every read fails, as in a database outage. */
export const brokenSource = (): ContentSource => {
  const fail = async () => {
    throw new TypeError('secret-host refused');
  };
  return {
    allowClosed: false,
    listDates: fail,
    previousDate: fail,
    puzzleNumbers: fail,
    correctedDates: fail,
    getPuzzle: fail,
  };
};

export const FORBIDDEN_KEYS = ['lieIndex', 'lieNote', 'expansion', 'source', 'sources'];

/** Every object key at any depth of a JSON value. */
export function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, keys));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      allKeys(v, keys);
    }
  }
  return keys;
}

export const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
