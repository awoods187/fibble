import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PuzzleStore } from '@fibble/db';
import { type Puzzle, PuzzleSchema, type Round, RoundSchema } from '@fibble/shared';
import { z } from 'zod';
import { canonical } from '../publish/plan';
import { type ApprovedRound, ApprovedRoundSchema } from '../review/schemas';
import { planSwap, type SwapPlan } from './swap';

interface Folder<T> {
  items: { file: string; value: T }[];
  /** Files that couldn't be read, with why. */
  bad: string[];
}

/** Every JSON file in a folder that `pick` accepts, sorted by name; unreadable ones are listed. */
async function readFolder<T>(
  dir: string,
  schema: z.ZodType<T>,
  what: string,
  pick = (name: string) => name.endsWith('.json'),
): Promise<Folder<T>> {
  const out: Folder<T> = { items: [], bad: [] };
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return { items: [], bad: [`${dir} can't be read as a folder`] };
  }
  for (const name of names.filter(pick).sort()) {
    const file = join(dir, name);
    try {
      const parsed = schema.safeParse(JSON.parse(await readFile(file, 'utf8')));
      if (parsed.success) out.items.push({ file, value: parsed.data });
      else out.bad.push(`${file} is not ${what}`);
    } catch {
      out.bad.push(`${file} can't be read as JSON`);
    }
  }
  return out;
}

const loadBank = (dir: string) => readFolder(dir, PuzzleSchema, 'a valid puzzle day');
/** A missing spares or review-log folder is just empty; a missing bank is a wrong path. */
const loadSpares = async (dir: string): Promise<Folder<ApprovedRound>> =>
  existsSync(dir)
    ? readFolder(dir, ApprovedRoundSchema, 'an approved round')
    : { items: [], bad: [] };

/** The part of a swap's log entry that later runs read back. */
const SwapLogSchema = z.object({ removed: RoundSchema });
const loadRemoved = async (dir: string): Promise<Folder<{ removed: Round }>> =>
  existsSync(dir)
    ? readFolder(dir, SwapLogSchema, 'a swap record', (n) => /^swap-.*\.json$/.test(n))
    : { items: [], bad: [] };

/** For building and stocking up, which can wait: stop at the first unreadable file. */
function strict<T>(folder: Folder<T>): Folder<T>['items'] {
  if (folder.bad.length) throw new Error(folder.bad.join('\n'));
  return folder.items;
}
export const readBank = async (dir: string): Promise<Puzzle[]> =>
  strict(await loadBank(dir)).map((i) => i.value);
export const readSpares = async (dir: string): Promise<{ file: string; spare: ApprovedRound }[]> =>
  strict(await loadSpares(dir)).map((i) => ({ file: i.file, spare: i.value }));
/** Rounds the kill switch pulled from live days, from the review log. */
export const readRemovedRounds = async (dir: string): Promise<Round[]> =>
  strict(await loadRemoved(dir)).map((i) => i.value.removed);

export interface KillSwitchOptions {
  store: Pick<PuzzleStore, 'getDays' | 'replaceDay'>;
  bankDir: string;
  sparesDir: string;
  logDir: string;
  date: string;
  round: number;
  spareId?: string;
  reason: string;
  /** Write the swap. Without it, only plan. */
  apply: boolean;
  now: Date;
}

export type KillSwitchResult =
  | { status: 'refused'; reason: string; notices: string[] }
  | { status: 'planned'; plan: SwapPlan & { ok: true }; notices: string[] }
  /** The database failed and can't be read back, so nobody knows whether the swap is live. */
  | { status: 'unknown'; plan: SwapPlan & { ok: true }; notices: string[] }
  /** Live. `warnings` lists any local record that still needs fixing by hand. */
  | {
      status: 'swapped';
      plan: SwapPlan & { ok: true };
      logFile: string;
      warnings: string[];
      notices: string[];
    };

/**
 * Replace one live round. The database goes first, because that's what players see; it's
 * written only if the day is still exactly what was read. Then the local records follow: the
 * bank file, the used spare and the review log.
 */
export async function runKillSwitch(o: KillSwitchOptions): Promise<KillSwitchResult> {
  const notices: string[] = [];
  const refused = (reason: string): KillSwitchResult => ({ status: 'refused', reason, notices });
  if (!existsSync(o.bankDir)) return refused(`there is no bank folder at ${o.bankDir}`);
  const [spareFolder, bankFolder, removedFolder, days] = await Promise.all([
    loadSpares(o.sparesDir),
    loadBank(o.bankDir),
    loadRemoved(o.logDir),
    o.store.getDays([o.date]),
  ]);
  // An unrelated broken file must not keep a wrong round live: carry on without it, and say so.
  for (const bad of [...spareFolder.bad, ...bankFolder.bad, ...removedFolder.bad]) {
    notices.push(`skipped, so not checked for repeats: ${bad}`);
  }
  if (!existsSync(o.logDir)) notices.push(`there is no review log at ${o.logDir} yet`);
  const spares = spareFolder.items.map((i) => ({ file: i.file, spare: i.value }));
  const bank = bankFolder.items.map((i) => i.value);
  const stored = days.get(o.date);
  const plan = planSwap({
    date: o.date,
    round: o.round,
    stored,
    spares: spares.map((s) => s.spare),
    bank,
    removed: removedFolder.items.map((i) => i.value.removed),
    spareId: o.spareId,
    now: o.now,
  });
  if (!plan.ok) return refused(plan.reason);
  notices.push(...plan.notices);
  if (!o.apply) return { status: 'planned', plan, notices };
  if (!o.spareId) return refused('name the spare to use when applying');

  let replaced: boolean;
  try {
    replaced = await o.store.replaceDay(o.date, stored, plan.puzzle);
  } catch {
    // The write may have gone through with only its reply lost: look before deciding.
    try {
      const now = (await o.store.getDays([o.date])).get(o.date);
      if (canonical(now) === canonical(stored)) {
        return refused('the database refused or dropped the write; try again');
      }
      replaced = canonical(now) === canonical(plan.puzzle);
    } catch {
      return { status: 'unknown', plan, notices };
    }
  }
  if (!replaced) return refused(`${o.date} changed while this ran: do a new dry run`);

  // The swap is live. Nothing below may throw it away, so problems become warnings.
  const warnings: string[] = [];
  const attempt = async (what: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      warnings.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const stamp = o.now.toISOString().replace(/[:.]/g, '-');
  const logFile = join(o.logDir, `swap-${o.date}-round-${o.round}-${stamp}.json`);
  await attempt('review log not written', async () => {
    await mkdir(o.logDir, { recursive: true });
    const entry = {
      swappedAt: o.now.toISOString(),
      date: o.date,
      round: o.round,
      reason: o.reason,
      removed: plan.before,
      replacement: plan.spare,
    };
    await writeFile(logFile, JSON.stringify(entry, null, 2) + '\n', { flag: 'wx' });
  });
  await attempt('bank file not updated', async () => {
    const file = join(o.bankDir, `${o.date}.json`);
    const banked = bank.find((p) => p.date === o.date);
    if (!banked) throw new Error(`${file} is missing or can't be read`);
    if (canonical(banked) !== canonical(stored)) {
      throw new Error(`${file} already differed from the live day`);
    }
    await writeFile(file, JSON.stringify(plan.puzzle, null, 2) + '\n');
  });
  // Keep the spare if it isn't in the log: that would be its only other record.
  if (existsSync(logFile)) {
    await attempt('used spare not removed', async () => {
      const used = spares.find((s) => s.spare.roundId === plan.spare.roundId);
      if (used) await rm(used.file);
    });
  }
  return { status: 'swapped', plan, logFile, warnings, notices };
}
