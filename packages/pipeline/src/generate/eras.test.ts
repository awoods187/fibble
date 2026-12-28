import { describe, expect, it } from 'vitest';
import { describePlan, type Era, ERAS, eraOf, eraTell, hasVagueDecade, planEras } from './eras';

// Made-up statements; no real puzzle content.
describe('eraOf', () => {
  it.each<[string, Era]>([
    ['The harbour town of Quillmouth paid its fishermen in salted herring.', 'undated'],
    ['A wall 1200 metres long and 90 centimetres thick.', 'before-1800'], // a known false positive
    ['In 1750 the village of Brindle elected a goose as mayor.', 'before-1800'],
    ['A 14th-century bell in Vell rang 13 times at noon.', 'before-1800'],
    ['Potters in the 4th century BC signed their jars twice.', 'before-1800'],
    ['In the 1920s a ferry crew kept a goat aboard.', '1800-1989'],
    ['A 19th-century lamp in Vell burned herring oil.', '1800-1989'],
    ['In 2017 a warehouse roof in Vell fell in.', '1990-on'],
    ['Founded in 1870, the club moved to Vell in 2004.', '1990-on'],
    ['A tower 250 metres tall with 40 lifts.', 'undated'],
  ])('%s → %s', (text, era) => expect(eraOf(text)).toBe(era));
});

it('hasVagueDecade spots round decades, not exact years', () => {
  expect(hasVagueDecade('In the 1920s a ferry crew kept a goat.')).toBe(true);
  expect(hasVagueDecade('In 1920 a ferry crew kept a goat.')).toBe(false);
});

describe('planEras', () => {
  const truths = [
    ...Array<string>(6).fill('A statement with no date in it.'),
    ...Array<string>(2).fill('Something happened in 2010.'),
    ...Array<string>(2).fill('Something happened in 1930.'),
  ];

  it('is reproducible, and differs between rounds', () => {
    expect(planEras(truths, 5, 'a')).toEqual(planEras(truths, 5, 'a'));
    const plans = ['a', 'b', 'c', 'd'].map((s) => planEras(truths, 5, s).join());
    expect(new Set(plans).size).toBeGreaterThan(1);
  });

  it('follows how the truths are dated', () => {
    const plan = planEras(truths, 4000, 'seed');
    const share = (e: Era) => plan.filter((x) => x === e).length / plan.length;
    expect(share('undated')).toBeCloseTo(0.6, 1);
    expect(share('1990-on')).toBeCloseTo(0.2, 1);
    expect(share('1800-1989')).toBeCloseTo(0.2, 1);
    expect(share('before-1800')).toBe(0);
  });

  it('falls back to undated without truths', () => {
    expect(planEras([], 2, 's')).toEqual(['undated', 'undated']);
  });
});

it('describePlan gives one numbered line per lie', () => {
  expect(describePlan(['undated', '1990-on'])).toBe(
    '- Lie 1: no year, decade or century at all\n- Lie 2: set in 1990 or later, with a specific year',
  );
});

describe('eraTell', () => {
  const old = 'In 1930 it rained frogs.';
  const none = 'It rains frogs on Tuesdays.';

  it('is 1 when the only old card is always the lie', () => {
    expect(eraTell([{ lieIndex: 1, statements: [none, old, none] }], '1800-1989')).toBe(1);
  });
  it('is 0 when the only old card is always a truth', () => {
    expect(eraTell([{ lieIndex: 0, statements: [none, old, none] }], '1800-1989')).toBe(0);
  });
  it('is chance when no card matches, or all do', () => {
    expect(eraTell([{ lieIndex: 0, statements: [none, none, none] }], '1800-1989')).toBeCloseTo(
      1 / 3,
    );
    expect(eraTell([{ lieIndex: 0, statements: [old, old, old] }], '1800-1989')).toBeCloseTo(1 / 3);
  });
  it('is about chance for every era when lies follow planEras', () => {
    // Truths and lies drawn from one distribution: no era should find the lie.
    const text: Record<Era, string> = {
      undated: none,
      'before-1800': 'In 1700 it rained frogs.',
      '1800-1989': old,
      '1990-on': 'In 2010 it rained frogs.',
    };
    const pool = [none, none, none, old, text['1990-on'], text['before-1800']];
    const rounds = Array.from({ length: 3000 }, (_, i) => ({
      lieIndex: 0,
      statements: planEras(pool, 3, `r${i}`).map((e) => text[e]),
    }));
    for (const era of ERAS) expect(Math.abs(eraTell(rounds, era) - 1 / 3)).toBeLessThan(0.03);
  });
  it('is 0 for no rounds', () => expect(eraTell([], 'undated')).toBe(0));
});
