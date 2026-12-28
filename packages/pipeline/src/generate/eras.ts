import { createHash } from 'node:crypto';

/**
 * Time frames for lies (ADR 0016). Left alone, the model sets most lies in one favourite period
 * while the truths are dated differently, so a card's date can give the lie away.
 *
 * The fix is to draw each lie's time frame at random from the batch's own truths. If lies and
 * truths come from the same distribution, a card's date says nothing about which one is the lie.
 * (Copying the era of a truth in the same round would leak too: the odd one out would always
 * be true.)
 */

export const ERAS = ['undated', 'before-1800', '1800-1989', '1990-on'] as const;
export type Era = (typeof ERAS)[number];

const YEAR = /\b(1\d{3}|20[0-4]\d)s?\b/g;
/** "17th century", "14th-century". */
const CENTURY = /\b(\d{1,2})(?:st|nd|rd|th)[- ]century\b/i;
const BC = /\b\d+(?:st|nd|rd|th)?(?:[- ]century)? BCE?\b/i;
/** A round decade such as "the 1920s": a stock opening for lies that truths rarely use. */
const DECADE = /\b(?:1\d|20)\d0s\b/;

/** The time frame a statement is set in, from the latest year or century it names. */
export function eraOf(text: string): Era {
  const years = [...text.matchAll(YEAR)].map((m) => Number(m[1]));
  if (years.length) {
    const latest = Math.max(...years);
    if (latest >= 1990) return '1990-on';
    return latest >= 1800 ? '1800-1989' : 'before-1800';
  }
  if (BC.test(text)) return 'before-1800';
  const century = Number(CENTURY.exec(text)?.[1]);
  if (century) return century >= 21 ? '1990-on' : century >= 19 ? '1800-1989' : 'before-1800';
  return 'undated';
}

export const hasVagueDecade = (text: string) => DECADE.test(text);

/** A deterministic number in [0, 1) for a key, so a run can be reproduced. */
const draw = (key: string) =>
  parseInt(createHash('sha256').update(key).digest('hex').slice(0, 8), 16) / 0x1_0000_0000;

/** `count` time frames, each drawn independently from how the truths are dated. */
export function planEras(truthTexts: string[], count: number, seed: string): Era[] {
  const pool = truthTexts.map(eraOf);
  return Array.from(
    { length: count },
    (_, i) => pool[Math.floor(draw(`${seed}:${i}`) * pool.length)] ?? 'undated',
  );
}

const ERA_INSTRUCTIONS: Record<Era, string> = {
  undated: 'no year, decade or century at all',
  'before-1800': 'set before 1800, with a specific year or century',
  '1800-1989': 'set between 1800 and 1989, with a specific year',
  '1990-on': 'set in 1990 or later, with a specific year',
};

/** The plan as the prompt shows it, one line per lie. */
export const describePlan = (plan: Era[]) =>
  plan.map((era, i) => `- Lie ${i + 1}: ${ERA_INSTRUCTIONS[era]}`).join('\n');

export interface DatedRound {
  lieIndex: number;
  statements: string[];
}

/**
 * How often a player finds the lie by always picking a card from one era (guessing among ties,
 * and among all cards when none match). Chance is 1/3; well above it, dates give the lie away.
 */
export function eraTell(rounds: DatedRound[], era: Era): number {
  if (!rounds.length) return 0;
  const total = rounds.reduce((sum, { lieIndex, statements }) => {
    const matching = statements.flatMap((s, i) => (eraOf(s) === era ? [i] : []));
    const pool = matching.length ? matching : statements.map((_, i) => i);
    return sum + (pool.includes(lieIndex) ? 1 / pool.length : 0);
  }, 0);
  return total / rounds.length;
}
