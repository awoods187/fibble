import {
  CATEGORIES,
  type Category,
  isDateArchived,
  isDateReleased,
  isValidDateString,
  type Puzzle,
  PuzzleSchema,
  type Round,
} from '@fibble/shared';
import { describeSensitive, findSensitive } from '../content/sensitive';
import { repeats } from '../days/build';
import { roundTexts } from '../publish/plan';
import type { ApprovedRound } from '../review/schemas';

/**
 * The kill switch's rules (PRD F15, ADR 0015), as pure functions: which spares can replace a
 * live round, and what the day looks like afterwards. run.ts carries a swap out.
 */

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

export interface SwapInput {
  date: string;
  /** 1-based round number. */
  round: number;
  /** The day as it is in the database now. */
  stored: unknown;
  spares: ApprovedRound[];
  bank: Puzzle[];
  /** Rounds pulled from live days before. */
  removed: Round[];
  /** The spare to use; without it, the first usable one is proposed. */
  spareId?: string;
  now: Date;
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
  const { date, now } = input;
  const no = (reason: string): SwapPlan => ({ ok: false, reason });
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

  const inCategory = input.spares.filter((s) => s.round.category === before.category);
  const used = inUse([live.data, ...input.bank], input.removed);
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

  const replacement = spare.round;
  const after = PuzzleSchema.safeParse({
    ...live.data,
    rounds: live.data.rounds.map((r, i) => (i === input.round - 1 ? replacement : r)),
  });
  if (!after.success) return no('the new day fails the puzzle schema');
  // The other rounds are live already. If the filter now flags one, say so, but never let it stop
  // this swap: two flagged rounds would otherwise block each other.
  const notices = live.data.rounds.flatMap((r, i) => {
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
