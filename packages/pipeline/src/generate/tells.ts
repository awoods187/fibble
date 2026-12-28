import { type Era, eraOf, ERAS } from './eras';
import { type Region, regionOf, REGIONS } from './places';

/**
 * Tells: patterns that give lies away across rounds, such as "always pick the old one". The
 * spotter and the reviewer see one round at a time, so only a count over many rounds finds them.
 */

/** The part of a round these measures need: statements in card order, and which one is the lie. */
export interface TellRound {
  lieIndex: number;
  statements: { text: string }[];
}

/**
 * How often a player finds the lie by always picking a card that matches (guessing among ties,
 * and among all cards when none match). Chance is 1/3; well above it, the pattern gives the lie
 * away.
 */
export function pickTell(rounds: TellRound[], matches: (statement: string) => boolean): number {
  if (!rounds.length) return 0;
  const total = rounds.reduce((sum, { lieIndex, statements }) => {
    const matching = statements.flatMap((s, i) => (matches(s.text) ? [i] : []));
    const pool = matching.length ? matching : statements.map((_, i) => i);
    return sum + (pool.includes(lieIndex) ? 1 / pool.length : 0);
  }, 0);
  return total / rounds.length;
}

/** The tell for cards dated in one era. */
export const eraTell = (rounds: TellRound[], era: Era) => pickTell(rounds, (s) => eraOf(s) === era);

/** The tell for cards set in any of these regions. */
export const regionTell = (rounds: TellRound[], ...regions: Region[]) =>
  pickTell(rounds, (s) => regions.includes(regionOf(s)));

/**
 * Regions the truths mention least, measured together: a skew spread thinly over all three
 * looks harmless one region at a time.
 */
export const RARE_REGIONS: Region[] = ['latin-america', 'africa', 'asia'];

const pct = (x: number) => `${Math.round(100 * x)}%`;

/** The measurements to print for a set of rounds. */
export const describeTells = (rounds: TellRound[]): string[] => [
  `lie found by always picking one era (chance 33%): ${ERAS.map((e) => `${e} ${pct(eraTell(rounds, e))}`).join(', ')}`,
  `lie found by always picking one region (chance 33%): ${REGIONS.map((r) => `${r} ${pct(regionTell(rounds, r))}`).join(', ')}; ${RARE_REGIONS.join(' or ')} ${pct(regionTell(rounds, ...RARE_REGIONS))}`,
];
