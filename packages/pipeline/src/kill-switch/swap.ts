import {
  CATEGORIES,
  type Category,
  CorrectionSchema,
  isDateArchived,
  isDateReleased,
  isValidDateString,
  type Puzzle,
  PuzzleSchema,
  type Round,
  roundFingerprint,
} from '@fibble/shared';
import { describeSensitive, findSensitive } from '../content/sensitive';
import { repeats } from '../days/build';
import { canonical, roundTexts } from '../publish/plan';
import type { ApprovedRound } from '../review/schemas';

/**
 * The kill switch's rules (PRD F15, ADR 0015), as pure functions: which spares can replace a
 * live round, and what the day looks like afterwards. A round can also stay up with a correction,
 * for when there's no spare (ADR 0021). run.ts carries either out.
 */

/** Whether two rounds are the same apart from their corrections. */
export const sameRound = (a: Round, b: Round): boolean =>
  canonical({ ...a, corrections: undefined }) === canonical({ ...b, corrections: undefined });

/**
 * `round` with a note for everyone who answered the cards of `faulty`. Earlier corrections are kept,
 * since some players answered those cards; a new note on the same cards replaces the old one.
 */
export function withCorrection(round: Round, faulty: Round, note: string): Round {
  const fingerprint = roundFingerprint(faulty);
  const earlier = (faulty.corrections ?? []).filter((c) => c.fingerprint !== fingerprint);
  return { ...round, corrections: [...earlier, { fingerprint, note }] };
}

/** Rounds a spare must not repeat, and where they are, for messages. */
export interface InUse {
  where: string;
  rounds: Round[];
}

/** Everything a spare is compared with: the bank's days, and rounds pulled from live days. */
export const inUse = (bank: Puzzle[], removed: Round[]): InUse[] => [
  ...bank.map((p) => ({ where: p.date, rounds: p.rounds })),
  ...(removed.length ? [{ where: 'a round the kill switch removed', rounds: removed }] : []),
];

/** Why a spare can't be used, or undefined if it can. */
export function spareProblem(spare: ApprovedRound, used: InUse[]): string | undefined {
  const sensitive = findSensitive(...roundTexts(spare.round));
  if (sensitive.length) return `can't be used: ${describeSensitive(sensitive)}`;
  for (const { where, rounds } of used) {
    const clash = repeats(spare, rounds);
    if (clash === 'article') return `uses an article already in ${where}`;
    if (clash === 'statement') return `has a statement too similar to one in ${where}`;
  }
  return undefined;
}

/** What a correction needs. A swap needs the spares too. */
export interface CorrectionInput {
  date: string;
  /** 1-based round number. */
  round: number;
  /** What was wrong, in the words players will read. */
  note: string;
  /** The day as it is in the database now. */
  stored: unknown;
  now: Date;
}

export interface SwapInput extends CorrectionInput {
  spares: ApprovedRound[];
  bank: Puzzle[];
  /** Rounds pulled from live days before. */
  removed: Round[];
  /** The spare to use; without it, the first usable one is proposed. */
  spareId?: string;
}

/** The live round to fix, or why it can't be. */
function findLiveRound(
  input: CorrectionInput,
): { ok: true; live: Puzzle; before: Round } | { ok: false; reason: string } {
  const { date, now } = input;
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!isValidDateString(date)) return no(`${date} is not a real date`);
  if (!isDateReleased(date, now)) {
    return no(`${date} isn't live yet: fix its bank file and run publish-days instead`);
  }
  if (isDateArchived(date, now)) return no(`${date} is over: players can't open it any more`);
  if (input.stored === undefined) return no(`${date} isn't in the database`);
  const live = PuzzleSchema.safeParse(input.stored);
  if (!live.success) return no(`the stored puzzle for ${date} fails the schema`);
  if (live.data.date !== date) return no(`the stored puzzle for ${date} says ${live.data.date}`);
  const before = live.data.rounds[input.round - 1];
  if (!before) return no(`there is no round ${input.round}`);
  const note = CorrectionSchema.shape.note.safeParse(input.note);
  if (!note.success) return no(`the note can't be used: ${note.error.issues[0]?.message ?? ''}`);
  const sensitive = findSensitive(input.note);
  if (sensitive.length) return no(`the note can't be used: ${describeSensitive(sensitive)}`);
  return { ok: true, live: live.data, before };
}

/** The day with one round changed. */
const replaceRound = (day: Puzzle, n: number, round: Round) =>
  PuzzleSchema.safeParse({ ...day, rounds: day.rounds.map((r, i) => (i === n - 1 ? round : r)) });

export type KeepPlan =
  | { ok: true; before: Round; spare?: undefined; puzzle: Puzzle; notices: string[] }
  | { ok: false; reason: string };

/** Leave a faulty round up, but give everyone the point and say what was wrong (ADR 0021). */
export function planKeep(input: CorrectionInput): KeepPlan {
  const found = findLiveRound(input);
  if (!found.ok) return found;
  const { live, before } = found;
  const after = replaceRound(live, input.round, withCorrection(before, before, input.note));
  if (!after.success) return { ok: false, reason: 'the new day fails the puzzle schema' };
  return { ok: true, before, puzzle: after.data, notices: [] };
}

export type SwapPlan =
  | {
      ok: true;
      before: Round;
      spare: ApprovedRound;
      puzzle: Puzzle;
      otherSpares: number;
      notices: string[];
    }
  | { ok: false; reason: string };

export function planSwap(input: SwapInput): SwapPlan {
  const no = (reason: string): SwapPlan => ({ ok: false, reason });
  const found = findLiveRound(input);
  if (!found.ok) return found;
  const { live, before } = found;

  const inCategory = input.spares.filter((s) => s.round.category === before.category);
  const used = inUse([live, ...input.bank], input.removed);
  const checked = inCategory.map((s) => ({ spare: s, problem: spareProblem(s, used) }));
  const usable = checked.filter((c) => !c.problem);
  let spare = usable[0]?.spare;
  if (input.spareId) {
    const named = checked.find((c) => c.spare.roundId === input.spareId);
    if (!named) return no(`no ${before.category} spare is called ${input.spareId}`);
    if (named.problem) return no(`spare ${input.spareId} ${named.problem}`);
    spare = named.spare;
  }
  if (!spare) {
    const why = checked.map((c) => `; ${c.spare.roundId} ${c.problem}`).join('');
    return no(`no usable ${before.category} spare (${inCategory.length} in spares/)${why}`);
  }

  const after = replaceRound(live, input.round, withCorrection(spare.round, before, input.note));
  if (!after.success) return no('the new day fails the puzzle schema');
  // The other rounds are live already. If the filter now flags one, say so, but never let it stop
  // this swap: two flagged rounds would otherwise block each other.
  const notices = live.rounds.flatMap((r, i) => {
    const hits = i === input.round - 1 ? [] : findSensitive(...roundTexts(r));
    return hits.length
      ? [`round ${i + 1} of this day may need replacing too: ${describeSensitive(hits)}`]
      : [];
  });
  return {
    ok: true,
    before,
    spare,
    puzzle: after.data,
    otherSpares: usable.length - 1,
    notices,
  };
}

/**
 * How many spares each category has that could be used today. Spares that repeat each other
 * count once, because using one rules out the other.
 */
export function countSpares(spares: ApprovedRound[], used: InUse[]): Map<Category, number> {
  const usable: ApprovedRound[] = [];
  for (const s of spares) {
    if (!spareProblem(s, [...used, spareUse(usable)])) usable.push(s);
  }
  return new Map(
    CATEGORIES.map((c) => [c.name, usable.filter((s) => s.round.category === c.name).length]),
  );
}

const spareUse = (spares: ApprovedRound[]): InUse => ({
  where: 'another spare',
  rounds: spares.map((s) => s.round),
});

/** Approved rounds to set aside so every category has `perCategory` usable spares. */
export function pickSpares(
  approved: ApprovedRound[],
  existing: ApprovedRound[],
  used: InUse[],
  perCategory: number,
): ApprovedRound[] {
  const have = countSpares(existing, used);
  const picks: ApprovedRound[] = [];
  for (const r of approved) {
    const n = have.get(r.round.category) ?? 0;
    if (n >= perCategory || spareProblem(r, [...used, spareUse([...existing, ...picks])])) continue;
    picks.push(r);
    have.set(r.round.category, n + 1);
  }
  return picks;
}

/** spares/<category>-<roundId>.json */
export function spareFileName(r: ApprovedRound): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  return `${slug(r.round.category)}-${slug(r.roundId)}.json`;
}
