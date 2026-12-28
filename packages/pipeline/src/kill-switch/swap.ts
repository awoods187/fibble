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
import { tooSimilar } from '../days/build';
import { checkDay } from '../publish/plan';
import type { ApprovedRound } from '../review/schemas';

/**
 * The kill switch's rules (PRD F15, ADR 0015), as pure functions: which spares can replace a
 * live round, and what the day looks like afterwards. run.ts carries a swap out.
 */

/** Why a spare can't be used next to these days, or undefined if it can. */
export function spareProblem(spare: ApprovedRound, days: Puzzle[]): string | undefined {
  for (const day of days) {
    for (const s of day.rounds.flatMap((r) => r.statements)) {
      if (s.source && spare.sourceTitles.includes(s.source.title)) {
        return `uses an article already in ${day.date}`;
      }
      if (spare.round.statements.some((x) => tooSimilar(x.text, s.text))) {
        return `a statement is too similar to one in ${day.date}`;
      }
    }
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
  /** The spare to use; without it, the first usable one is proposed. */
  spareId?: string;
  now: Date;
}

export type SwapPlan =
  | { ok: true; before: Round; spare: ApprovedRound; puzzle: Puzzle; otherSpares: number }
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
  const before = live.data.rounds[input.round - 1];
  if (!before) return no(`there is no round ${input.round}`);

  const inCategory = input.spares.filter((s) => s.round.category === before.category);
  const checked = inCategory.map((s) => ({
    spare: s,
    problem: spareProblem(s, [live.data, ...input.bank]),
  }));
  const usable = checked.filter((c) => !c.problem);
  let spare = usable[0]?.spare;
  if (input.spareId) {
    const named = checked.find((c) => c.spare.roundId === input.spareId);
    if (!named) return no(`no ${before.category} spare is called ${input.spareId}`);
    if (named.problem) return no(`spare ${input.spareId} ${named.problem}`);
    spare = named.spare;
  }
  if (!spare) {
    return no(`no usable ${before.category} spare (${inCategory.length} in spares/)`);
  }

  const replacement = spare.round;
  const puzzle = {
    ...live.data,
    rounds: live.data.rounds.map((r, i) => (i === input.round - 1 ? replacement : r)),
  };
  const check = checkDay(date, puzzle, live.data.sample ?? false);
  if (!check.ok) return no(`the new day ${check.reason}`);
  return { ok: true, before, spare, puzzle: check.puzzle, otherSpares: usable.length - 1 };
}

/** How many spares each category has that could be used today. */
export function countSpares(spares: ApprovedRound[], bank: Puzzle[]): Map<Category, number> {
  const usable = spares.filter((s) => !spareProblem(s, bank));
  return new Map(
    CATEGORIES.map((c) => [c.name, usable.filter((s) => s.round.category === c.name).length]),
  );
}

/** Approved rounds to set aside so every category has `perCategory` usable spares. */
export function pickSpares(
  approved: ApprovedRound[],
  existing: ApprovedRound[],
  bank: Puzzle[],
  perCategory: number,
): ApprovedRound[] {
  const have = countSpares(existing, bank);
  const taken = new Set(existing.map((s) => s.roundId));
  const picks: ApprovedRound[] = [];
  for (const r of approved) {
    const n = have.get(r.round.category) ?? 0;
    if (n >= perCategory || taken.has(r.roundId) || spareProblem(r, bank)) continue;
    picks.push(r);
    taken.add(r.roundId);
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
