import { drawTexts } from './eras';
import {
  AMBIGUOUS,
  NAMED_REGIONS,
  type NamedRegion,
  NOT_PLACES,
  PEOPLES,
  PLACES,
} from './place-names';

/**
 * Places for lies (ADR 0018), the same fix as time frames (ADR 0017). Told to look beyond
 * Europe, the model set most lies in regions the truths rarely mention, so the setting gave the
 * lie away. Each lie's region is now drawn from the batch's own truths.
 */

/** `little-known`: names a place, but one the list doesn't know, such as a small town. */
export const REGIONS = ['unplaced', 'little-known', ...NAMED_REGIONS] as const;
export type Region = (typeof REGIONS)[number];

const invert = (names: Record<NamedRegion, string[]>) =>
  new Map(NAMED_REGIONS.flatMap((r) => names[r].map((n): [string, NamedRegion] => [n, r])));
const PLACE_REGION = invert(PLACES);
const PEOPLE_REGION = invert(PEOPLES);
const AMBIGUOUS_REGION = invert(AMBIGUOUS);

/** Longest first, so a regex prefers "South African" to "South Africa". */
const anyOf = (names: Iterable<string>) =>
  [...names]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replaceAll('.', '\\.'))
    .join('|');
const START = '(?<![\\p{L}\\d])';
const END = '(?![\\p{L}\\d])';
const PEOPLE = `(?:${anyOf(PEOPLE_REGION.keys())})(?:s|m[ae]n|wom[ae]n)?`;

const PLACE_RE = new RegExp(`${START}(${anyOf(PLACE_REGION.keys())})${END}`, 'gu');
const PEOPLE_RE = new RegExp(
  `${START}(${anyOf(PEOPLE_REGION.keys())})(?:s|m[ae]n|wom[ae]n)?${END}`,
  'gu',
);
/** Words that make an ambiguous name a place: "in Turkey", "southern Chad", "Athens, Georgia". */
const PLACING =
  '(?:(?:[Ii]n|[Nn]ear|[Ff]rom|[Aa]cross|[Tt]hrough|[Tt]hroughout|[Aa]round|[Oo]utside|[Oo]f|' +
  '[Cc]entral|(?:[Nn]orth|[Ss]outh)?(?:[Ee]ast|[Ww]est)ern|[Nn]orthern|[Ss]outhern)\\s|' +
  '\\p{Lu}\\p{L}+,\\s)';
const AMBIGUOUS_NAMES = anyOf(AMBIGUOUS_REGION.keys());
const AMBIGUOUS_RE = new RegExp(
  `(?<=${START}${PLACING})(${AMBIGUOUS_NAMES})${END}(?!\\s\\p{Lu})` +
    `|(?<=${START}(?:[Aa]n?|[Tt]he)\\s)(${AMBIGUOUS_NAMES})(?=\\s\\p{Ll}|[.,;])` +
    `|(?<!\\p{Lu}\\p{L}*\\s)${START}(${AMBIGUOUS_NAMES})(?=['’]s\\s)`,
  'gu',
);

/** "Welsh village": a nationality that says where something is, not who someone is. */
const LOCATED =
  /^\s(?:village|town|city|island|islands|archipelago|province|region|coast|capital|countryside|port|valley|desert|mountains?|state)\b/u;
/** A language isn't a place: "the oldest Welsh word", "taught English phrases", "in French." */
const LANGUAGE = new RegExp(
  `${START}${PEOPLE}(?:-language|\\s(?:words?|phrases?|language|alphabet|dictionary|for\\s['‘"“]))` +
    `|(?<=${START}(?:in|into|speaks?|spoke|spoken|speaking|neither|nor)\\s)${PEOPLE}(?=[.,;]|$|\\s(?:and|or|nor|but)\\s)`,
  'gu',
);
const IGNORED = new RegExp(`${START}(?:${NOT_PLACES.map((p) => p.source).join('|')})`, 'gu');
/** "African American", "Irish-American": American, whatever comes first. */
const HYPHENATED = /^[ -]Americans?(?![\p{L}\d])/u;

const MONTHS_AND_DAYS =
  'January|February|March|April|May|June|July|August|September|October|November|December|' +
  'Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Christmas|Easter';
/** Wording that names a place we don't know: "in Quillmouth", "Mount Brindle", "Vell Valley". */
const LITTLE_KNOWN = new RegExp(
  `${START}(?:in|near|outside)\\s(?!(?:${MONTHS_AND_DAYS})${END})\\p{Lu}\\p{Ll}+` +
    `|${START}(?:Mount|Lake|Cape|Fort|Port|Isle of|[Uu]niversity of|[Vv]illage of|[Tt]own of|[Cc]ity of|[Ii]sland of)\\s\\p{Lu}` +
    `|${START}(?!(?:The|A|An|This|Its|His|Her|Their|Every|One)\\s)\\p{Lu}\\p{L}+\\s(?:Island|Valley|River|Tunnel|Bay|County|National Park|Mountain|Beach|Falls|Harbou?r)${END}`,
  'u',
);

interface Named {
  region: NamedRegion;
  start: number;
  end: number;
}

/**
 * The part of the world a statement is set in: the first place it names, or, when it names none,
 * the first nationality. "A British botanist in Kenya" is set in Africa. In "Cambridge,
 * Massachusetts", the second name says which Cambridge.
 */
export function regionOf(text: string): Region {
  // Blank out what isn't a place, keeping every position the same.
  const blank = (m: string) => '_'.repeat(m.length);
  const t = text.replace(IGNORED, blank).replace(LANGUAGE, blank);

  const places: Named[] = [];
  const peoples: Named[] = [];
  const add = (to: Named[], m: RegExpMatchArray, region: NamedRegion | undefined) => {
    if (region) to.push({ region, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  };
  for (const m of t.matchAll(PLACE_RE)) add(places, m, PLACE_REGION.get(m[1] ?? ''));
  for (const m of t.matchAll(AMBIGUOUS_RE))
    add(places, m, AMBIGUOUS_REGION.get(m[1] ?? m[2] ?? m[3] ?? ''));
  for (const m of t.matchAll(PEOPLE_RE)) {
    const after = t.slice((m.index ?? 0) + m[0].length);
    if (HYPHENATED.test(after)) add(peoples, m, 'us-canada');
    else add(LOCATED.test(after) ? places : peoples, m, PEOPLE_REGION.get(m[1] ?? ''));
  }

  const first = (named: Named[]) => named.sort((a, b) => a.start - b.start)[0];
  let place = first(places);
  // "Town, State": follow the commas, unless it's a list ("London, Paris and Tokyo").
  for (const next of places) {
    if (
      place &&
      t.slice(place.end, next.start) === ', ' &&
      !/^,? (?:and|or) /.test(t.slice(next.end))
    )
      place = next;
  }
  if (place) return place.region;
  return first(peoples)?.region ?? (LITTLE_KNOWN.test(t) ? 'little-known' : 'unplaced');
}

/**
 * `count` regions, drawn from the batch's truths. The same seed picks the same truths as
 * `planEras`, so each lie copies the era and region of one real fact, never an odd pairing.
 */
export const planRegions = (truthTexts: string[], count: number, seed: string): Region[] =>
  drawTexts(truthTexts, count, seed).map(regionOf);

const REGION_INSTRUCTIONS: Record<Region, string> = {
  unplaced: 'names no country, city, region or nationality at all',
  'little-known':
    'names a real but little-known town, valley or mountain, and nothing that says which country it is in',
  'britain-ireland': 'set in Britain or Ireland',
  europe: 'set in Europe, outside Britain and Ireland',
  'us-canada': 'set in the United States or Canada',
  'latin-america': 'set in Latin America or the Caribbean',
  africa: 'set in Africa',
  asia: 'set in Asia or the Middle East',
  oceania: 'set in Australia, New Zealand or the Pacific',
};

/** The plan as the prompt shows it, one line per lie. */
export const describeRegions = (plan: Region[]) =>
  plan.map((region, i) => `- Lie ${i + 1}: ${REGION_INSTRUCTIONS[region]}`).join('\n');
