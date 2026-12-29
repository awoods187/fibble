import { existsSync } from 'node:fs';
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PuzzleStore } from '@fibble/db';
import { ownCorrection, type Puzzle, PuzzleSchema, type Round, RoundSchema } from '@fibble/shared';
import { z } from 'zod';
import { canonical } from '../publish/plan';
import { type ApprovedRound, ApprovedRoundSchema } from '../review/schemas';
import { type KeepPlan, planKeep, planSwap, sameRound, type SwapPlan } from './swap';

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
const SwapLogSchema = z.object({
  removed: RoundSchema,
  replacement: z.object({ roundId: z.string() }).optional(),
});
const loadRemoved = async (dir: string): Promise<Folder<z.infer<typeof SwapLogSchema>>> =>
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
/**
 * Rounds the kill switch pulled from live days, from the review log. A missing folder is an error
 * here: it's most likely a wrong path, and carrying on could bring a faulty round back.
 */
export async function readRemovedRounds(dir: string): Promise<Round[]> {
  if (!existsSync(dir)) {
    throw new Error(
      `There is no review log at ${dir}, so removed rounds can't be left out. Pass --log.`,
    );
  }
  return strict(await loadRemoved(dir)).map((i) => i.value.removed);
}

export interface KillSwitchOptions {
  store: Pick<PuzzleStore, 'getDays' | 'replaceDay'>;
  bankDir: string;
  sparesDir: string;
  logDir: string;
  date: string;
  round: number;
  spareId?: string;
  /** Leave the round up and only correct it, for when there's no spare (ADR 0021). */
  keep?: boolean;
  reason: string;
  /** What was wrong, in the words players will read. */
  note: string;
  /** Write the swap. Without it, only plan. */
  apply: boolean;
  now: Date;
  /** Pause between looks at the database after a lost connection (tests pass a no-op). */
  wait?: () => Promise<void>;
}

/** What will go live. Only a swap has a spare. */
export type LivePlan = (SwapPlan & { ok: true }) | (KeepPlan & { ok: true });

export type KillSwitchResult =
  | { status: 'refused'; reason: string; notices: string[] }
  | { status: 'planned'; plan: LivePlan; notices: string[] }
  /**
   * The connection failed and the swap hasn't shown up, but still might. The log entry is kept, and
   * running the same command again finishes or retries it.
   */
  | {
      status: 'unknown';
      plan: LivePlan;
      error: string;
      logFile: string;
      notices: string[];
    }
  /** The change was already live from an interrupted run; the local records are now caught up. */
  | { status: 'finished'; live: Round; warnings: string[]; notices: string[] }
  /** Live. `warnings` lists any local record that still needs fixing by hand. */
  | {
      status: 'live';
      plan: LivePlan;
      logFile: string;
      warnings: string[];
      notices: string[];
    };

/** An error's message, without any connection string a driver may have put in it. */
const safeMessage = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(
    /postgres(ql)?:\/\/\S+/g,
    '<connection string>',
  );

/**
 * Whether Postgres itself refused the statement, so it certainly didn't happen: the error carries
 * an SQLSTATE code. Not proof: a lost connection (08), a server shutting down (57P) or "completion
 * unknown" (40003), which can all follow a commit. Node's own codes (EPIPE) start with E.
 */
const databaseRefused = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^(?!08|57P|40003|E)[0-9A-Z]{5}$/.test(code);
};

/** Write a whole file or nothing: a cut-off write must not leave half a JSON file behind. */
async function writeWhole(file: string, value: unknown): Promise<void> {
  const temp = `${file}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n');
    await rename(temp, file);
  } catch (e) {
    await rm(temp, { force: true }).catch(() => {});
    throw e;
  }
}

const sleep = () => new Promise<void>((done) => setTimeout(done, 2000));

/**
 * Replace or correct one live round. The log entry is written first, so no failure can lose which round was
 * removed and why. Then the database, because that's what players see, and only if the day is
 * still exactly what was read. The bank file and the used spare follow. A run that was cut off can
 * be repeated: it finishes what's left.
 */
export async function runKillSwitch(o: KillSwitchOptions): Promise<KillSwitchResult> {
  const notices: string[] = [];
  const refused = (reason: string): KillSwitchResult => ({ status: 'refused', reason, notices });
  if (!existsSync(o.bankDir)) return refused(`there is no bank folder at ${o.bankDir}`);
  // The log says which rounds were removed before; without it one could come back.
  if (!existsSync(o.logDir)) return refused(`there is no review log folder at ${o.logDir}`);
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
  if (o.keep && o.spareId) return refused('a round that stays up needs no spare');
  if (!bankFolder.items.length) return refused(`there are no readable days in ${o.bankDir}`);
  const spares = spareFolder.items.map((i) => ({ file: i.file, spare: i.value }));
  const bank = bankFolder.items.map((i) => i.value);
  const stored = days.get(o.date);
  const bankFile = join(o.bankDir, `${o.date}.json`);
  const banked = bank.find((p) => p.date === o.date);

  const stamp = o.now.toISOString().replace(/[:.]/g, '-');
  // Only `swap-` files list removed rounds: one that stayed up is still in the bank.
  const kind = o.keep ? 'correction' : 'swap';
  const logFile = join(o.logDir, `${kind}-${o.date}-round-${o.round}-${stamp}.json`);
  const about = { date: o.date, round: o.round, reason: o.reason, note: o.note };
  const record = (faulty: Round, replacement?: ApprovedRound) =>
    writeWhole(
      logFile,
      replacement
        ? { swappedAt: o.now.toISOString(), ...about, removed: faulty, replacement }
        : { correctedAt: o.now.toISOString(), ...about, corrected: faulty },
    );

  const warnings: string[] = [];
  /** Once a change is live: make the bank match, and only then take a used spare out. */
  const catchUp = async (live: Puzzle, spareFile?: string) => {
    try {
      if (!banked) throw new Error(`${bankFile} is missing or can't be read`);
      const others = (p: Puzzle) =>
        canonical({ ...p, rounds: p.rounds.filter((_, i) => i !== o.round - 1) });
      if (others(banked) !== others(live)) {
        throw new Error(`${bankFile} differs from the live day in more than this round`);
      }
      if (canonical(banked) !== canonical(live)) await writeWhole(bankFile, live);
    } catch (e) {
      // The spare's file is how a repeat run knows there's something to finish, so it stays.
      warnings.push(`bank file not updated: ${safeMessage(e)}. Then run the same command again`);
      return;
    }
    if (!spareFile) return;
    await rm(spareFile, { force: true }).catch((e: unknown) => {
      warnings.push(`used spare not removed: ${safeMessage(e)}`);
    });
  };

  // A spare that's still in the folder but already live is a run that was cut off. Naming it
  // finishes its records; naming another spare replaces it like any live round.
  const live = PuzzleSchema.safeParse(stored);
  const liveRound = live.success ? live.data.rounds[o.round - 1] : undefined;
  const landed = liveRound && spares.find((s) => sameRound(s.spare.round, liveRound));
  if (live.success && liveRound && landed) {
    const id = landed.spare.roundId;
    if (o.apply && o.spareId === id) {
      if (!removedFolder.items.some((i) => i.value.replacement?.roundId === id)) {
        const old = banked?.rounds[o.round - 1];
        if (old && !sameRound(old, liveRound)) {
          try {
            await record(old, landed.spare);
          } catch (e) {
            return refused(`the review log can't be written: ${safeMessage(e)}`);
          }
        } else {
          warnings.push(`no swap record in ${o.logDir} says which round spare ${id} replaced`);
        }
      }
      await catchUp(live.data, landed.file);
      return { status: 'finished', live: liveRound, warnings, notices };
    }
    notices.push(
      `spare ${id} is already live in this round, from a run that was cut off. ` +
        `To finish its records: --spare ${id} --apply`,
    );
  }

  // The same goes for a correction that's already live.
  if (o.keep && live.success && liveRound && ownCorrection(liveRound) === o.note) {
    if (!o.apply) {
      return refused('this correction is already live. To finish its records, add --apply');
    }
    await catchUp(live.data);
    return { status: 'finished', live: liveRound, warnings, notices };
  }

  const change = { date: o.date, round: o.round, note: o.note, stored, now: o.now };
  const plan = o.keep
    ? planKeep(change)
    : planSwap({
        ...change,
        spares: spares.map((s) => s.spare),
        bank,
        removed: removedFolder.items.map((i) => i.value.removed),
        spareId: o.spareId,
      });
  if (!plan.ok) return refused(plan.reason);
  notices.push(...plan.notices);
  if (!o.apply) return { status: 'planned', plan, notices };
  const used = spares.find((s) => s.spare.roundId === o.spareId);
  if (!o.keep && !used) return refused('name the spare to use when applying');

  try {
    await record(plan.before, plan.spare);
  } catch (e) {
    return refused(`the review log can't be written: ${safeMessage(e)}`);
  }
  /** The change certainly didn't happen, so its log entry goes. */
  const undone = async (reason: string) => {
    await rm(logFile, { force: true }).catch(() => {
      notices.push(`delete ${logFile}: it records a change that didn't happen`);
    });
    return refused(reason);
  };

  let replaced: boolean;
  try {
    replaced = await o.store.replaceDay(o.date, stored, plan.puzzle);
  } catch (e) {
    const error = safeMessage(e);
    if (databaseRefused(e)) return undone(`the database refused the write: ${error}`);
    // Only the connection failed. The write may have landed, or may still be about to.
    replaced = await landedAfterAll(o, plan.puzzle);
    if (!replaced) return { status: 'unknown', plan, error, logFile, notices };
  }
  if (!replaced) return undone(`${o.date} changed while this ran: do a new dry run`);
  await catchUp(plan.puzzle, used?.file);
  return { status: 'live', plan, logFile, warnings, notices };
}

/** Look at the day a few times after a lost connection: is the new version live? */
async function landedAfterAll(o: KillSwitchOptions, expected: Puzzle): Promise<boolean> {
  for (let look = 0; look < 3; look++) {
    await (o.wait ?? sleep)();
    try {
      const now = (await o.store.getDays([o.date])).get(o.date);
      if (canonical(now) === canonical(expected)) return true;
    } catch {
      // Still down: look again.
    }
  }
  return false;
}
