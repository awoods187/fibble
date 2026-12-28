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
    'Salvador Dalí kept a drawer of spoons.',
    'Jack London collected doorbells.',
    'Michael Jordan sold his doorbell.',
    'French fries were served on slates.',
    'Lima beans rattle in a tin.',
    'A bell sold for US$5 million.',
    'The longest English word is a sneeze.',
    'The sign was painted in Welsh, then repainted.',
  ])('is not fooled by other meanings: %s', (text) => expect(regionOf(text)).toBe('unplaced'));

  it.each<[string, Region]>([
    ['In Turkey, a village whistles its gossip.', 'asia'],
    ['A path across southeastern Turkey is lined with figs.', 'asia'],
    ["Turkey's oldest goat has a passport.", 'asia'],
    ['In Jordan, a post office is carved from salt.', 'asia'],
    ['A choir in Georgia sings to its goats.', 'us-canada'],
    ['Southern Chad has a museum of kites.', 'africa'],
    ['The Maya kept a calendar of frogs.', 'latin-america'],
    ['A Virginia farm grows square melons.', 'us-canada'],
  ])('an ambiguous name counts when the wording makes it a place: %s', (text, region) =>
    expect(regionOf(text)).toBe(region),
  );

  it.each<[string, Region]>([
    ['A Swede built a boat of ice.', 'europe'],
    ['Two Spaniards rowed a piano home.', 'europe'],
    ['A Briton taught geese to waltz.', 'britain-ireland'],
    ['A Belarusian choir rehearses underwater.', 'europe'],
    ['A Kuwaiti baker sells square bread.', 'asia'],
  ])('knows people by nationality: %s', (text, region) => expect(regionOf(text)).toBe(region));

  it.each<[string, Region]>([
    ['A British botanist in Kenya bred blue bees.', 'africa'],
    ['A Danish baker opened a shop in Peru.', 'latin-america'],
    ['Roman beads turned up in a Japanese village.', 'asia'],
    ['A Danish baker taught a Kenyan goat to dance.', 'europe'],
  ])('a place beats a nationality: %s', (text, region) => expect(regionOf(text)).toBe(region));

  it.each<[string, Region]>([
    ['A Cambridge, Massachusetts, lab built a fridge of ice.', 'us-canada'],
    ['A pub in Birmingham, Alabama, serves soup in hats.', 'us-canada'],
    ['A library in Alexandria, Virginia, lends out kites.', 'us-canada'],
    ['A bakery in Athens, Georgia, sells square bread.', 'us-canada'],
    ['Bakers in London, Tokyo and Lagos swapped hats.', 'britain-ireland'],
  ])('reads "Town, State", but not a list, as one place: %s', (text, region) =>
    expect(regionOf(text)).toBe(region),
  );

  it.each([
    'An African American inventor patented a lift for geese.',
    'An Irish-American choir sings to its goats.',
    'Two Chinese Americans rowed a piano home.',
  ])('compound nationalities are American: %s', (text) => expect(regionOf(text)).toBe('us-canada'));

  it("someone's title is not a place", () => {
    expect(regionOf('The Duke of Portland kept a tortoise in the hall.')).toBe('unplaced');
  });

  it.each([
    'The village of Smallbrook elected a goat.',
    'A bell in Quillmouth rings under water.',
    'Goats on Mount Brindle wear small boots.',
    'The Vell Valley echoes for a full minute.',
  ])('spots a place it does not know: %s', (text) => expect(regionOf(text)).toBe('little-known'));

  it.each([
    'A goat won a raffle in December 1930.',
    'The Island was a play with no words.',
    'In Goat Quest, a video game, players milk clouds.',
  ])('does not take every capital letter for a place: %s', (text) =>
    expect(regionOf(text)).toBe('unplaced'),
  );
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
