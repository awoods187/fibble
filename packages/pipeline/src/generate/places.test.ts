import { describe, expect, it } from 'vitest';
import { planEras } from './eras';
import { describeRegions, planRegions, type Region, regionOf } from './places';

// Made-up statements; no real puzzle content.
describe('regionOf', () => {
  it.each<[string, Region]>([
    ['A tower 250 metres tall with 40 lifts.', 'unplaced'],
    ['A Welsh choir sings to its sheep.', 'britain-ireland'],
    ['Two Scotsmen rowed a piano home.', 'britain-ireland'],
    ['A Frenchwoman taught geese to waltz.', 'europe'],
    ["Oslo's trams once carried only cheese.", 'europe'],
    ['A diner in Ohio serves soup in hats.', 'us-canada'],
    ['A Québec inn is built from old doors.', 'us-canada'],
    ['A São Paulo barber cuts hair by candlelight.', 'latin-america'],
    ['Kenyans raced wheelbarrows up the hill.', 'africa'],
    ['A Nepali teahouse floats on barrels.', 'asia'],
    ['A Fijian choir rehearses underwater.', 'oceania'],
  ])('%s → %s', (text, region) => expect(regionOf(text)).toBe(region));

  it.each<[string, Region]>([
    ['A New Mexico goat won a raffle.', 'us-canada'],
    ['An Indiana goat won a raffle.', 'us-canada'],
    ['A British Columbia goat won a raffle.', 'us-canada'],
    ['A South American goat won a raffle.', 'latin-america'],
    ['A New South Wales goat won a raffle.', 'oceania'],
    ['A Papua New Guinea goat won a raffle.', 'oceania'],
  ])('a longer name beats the one inside it: %s', (text, region) =>
    expect(regionOf(text)).toBe(region),
  );

  it.each([
    'Turkey sandwiches outsold every other lunch.',
    'Guinea pigs whistle when they hear a fridge.',
    'Java programs can print their own source.',
    'Darwin kept a tortoise in the hall.',
    'The china cups were polished each night.',
    'Hamburgers were served on slates.',
  ])('is not fooled by other meanings: %s', (text) => expect(regionOf(text)).toBe('unplaced'));

  it('still finds Turkey when the wording makes it a place', () => {
    expect(regionOf('A village in Turkey whistles its gossip.')).toBe('asia');
  });

  it('uses the first place named', () => {
    expect(regionOf('A Danish baker opened a shop in Peru.')).toBe('europe');
  });
});

describe('planRegions', () => {
  const truths = [
    ...Array<string>(6).fill('A statement with no place in it.'),
    ...Array<string>(2).fill('In 2010 something happened in Ohio.'),
    ...Array<string>(2).fill('In 1930 something happened in Wales.'),
  ];

  it('follows where the truths are set', () => {
    const plan = planRegions(truths, 4000, 'seed');
    const share = (r: Region) => plan.filter((x) => x === r).length / plan.length;
    expect(share('unplaced')).toBeCloseTo(0.6, 1);
    expect(share('us-canada')).toBeCloseTo(0.2, 1);
    expect(share('britain-ireland')).toBeCloseTo(0.2, 1);
    expect(share('africa')).toBe(0);
  });

  it('takes the era and the region of a lie from the same truth', () => {
    const eras = planEras(truths, 200, 'seed');
    const regions = planRegions(truths, 200, 'seed');
    const pairs = new Set(eras.map((e, i) => `${e} ${regions[i]}`));
    expect([...pairs].sort()).toEqual([
      '1800-1989 britain-ireland',
      '1990-on us-canada',
      'undated unplaced',
    ]);
  });

  it('falls back to unplaced without truths', () => {
    expect(planRegions([], 2, 's')).toEqual(['unplaced', 'unplaced']);
  });
});

it('describeRegions gives one numbered line per lie', () => {
  expect(describeRegions(['unplaced', 'africa'])).toBe(
    '- Lie 1: names no country, city, region or nationality at all\n- Lie 2: set in Africa',
  );
});
