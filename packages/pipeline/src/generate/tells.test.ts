import { describe, expect, it } from 'vitest';
import { type Era, ERAS, planEras } from './eras';
import { planRegions, type Region, REGIONS } from './places';
import { describeTells, eraTell, regionTell, type TellRound } from './tells';

// Made-up statements; no real puzzle content.
const round = (lieIndex: number, ...texts: string[]): TellRound => ({
  lieIndex,
  statements: texts.map((text) => ({ text })),
});
const old = 'In 1930 it rained frogs.';
const none = 'It rains frogs on Tuesdays.';
const peru = 'It rains frogs in Peru.';
const kenya = 'It rains frogs in Kenya.';
const nepal = 'It rains frogs in Nepal.';

describe('eraTell', () => {
  it('is 1 when the only old card is always the lie', () => {
    expect(eraTell([round(1, none, old, none)], '1800-1989')).toBe(1);
  });
  it('is 0 when the only old card is always a truth', () => {
    expect(eraTell([round(0, none, old, none)], '1800-1989')).toBe(0);
  });
  it('is chance when no card matches, or all do', () => {
    expect(eraTell([round(0, none, none, none)], '1800-1989')).toBeCloseTo(1 / 3);
    expect(eraTell([round(0, old, old, old)], '1800-1989')).toBeCloseTo(1 / 3);
  });
  it('is 0 for no rounds', () => expect(eraTell([], 'undated')).toBe(0));
});

describe('regionTell', () => {
  it('measures one region, or several together', () => {
    // The lie is always somewhere far off, but somewhere different each time.
    const rounds = [
      round(0, peru, none, none),
      round(1, none, kenya, none),
      round(2, none, none, nepal),
    ];
    expect(regionTell(rounds, 'africa')).toBeCloseTo((1 + 2 / 3) / 3);
    expect(regionTell(rounds, 'latin-america', 'africa', 'asia')).toBe(1);
    expect(regionTell(rounds, 'unplaced')).toBe(0);
  });
});

it('no era or region finds the lie when lies follow the plans', () => {
  const when: Record<Era, string> = {
    undated: '',
    'before-1800': 'In 1700, ',
    '1800-1989': 'In 1930, ',
    '1990-on': 'In 2010, ',
  };
  const where: Record<Region, string> = {
    unplaced: 'frogs fell',
    'little-known': 'frogs fell in Quillmouth',
    'britain-ireland': 'frogs fell on Wales',
    europe: 'frogs fell on Norway',
    'us-canada': 'frogs fell on Ohio',
    'latin-america': 'frogs fell on Peru',
    africa: 'frogs fell on Kenya',
    asia: 'frogs fell on Nepal',
    oceania: 'frogs fell on Fiji',
  };
  // Skewed the way real truths are: many undated and unplaced, a few of everything else.
  const pool = [
    ...Array<string>(5).fill(when.undated + where.unplaced),
    ...REGIONS.map((r) => when['1990-on'] + where[r]),
    ...ERAS.map((e) => when[e] + where.europe),
  ];
  const rounds = Array.from({ length: 3000 }, (_, i) => {
    const eras = planEras(pool, 3, `r${i}`);
    const regions = planRegions(pool, 3, `r${i}`);
    return round(0, ...eras.map((e, k) => when[e] + where[regions[k] ?? 'unplaced']));
  });
  for (const era of ERAS) expect(Math.abs(eraTell(rounds, era) - 1 / 3)).toBeLessThan(0.03);
  for (const r of REGIONS) expect(Math.abs(regionTell(rounds, r) - 1 / 3)).toBeLessThan(0.03);
});

it('describeTells prints eras, regions and the rare regions together', () => {
  const lines = describeTells([round(0, peru, none, none)]);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain('undated 33%');
  expect(lines[1]).toContain('unplaced 0%');
  expect(lines[1]).toContain('latin-america or africa or asia 100%');
});
