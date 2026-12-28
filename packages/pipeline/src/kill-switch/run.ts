import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PuzzleStore } from '@fibble/db';
import { type Puzzle, PuzzleSchema } from '@fibble/shared';
import { canonical } from '../publish/plan';
import { type ApprovedRound, ApprovedRoundSchema } from '../review/schemas';
import { planSwap, type SwapPlan } from './swap';

/** Every JSON file in a folder, sorted by name; none if the folder doesn't exist. */
async function readJsonFolder(dir: string): Promise<{ file: string; value: unknown }[]> {
  if (!existsSync(dir)) return [];
  const names = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  return Promise.all(
    names.map(async (f) => ({
      file: join(dir, f),
      value: JSON.parse(await readFile(join(dir, f), 'utf8')) as unknown,
    })),
  );
}

export async function readSpares(dir: string): Promise<{ file: string; spare: ApprovedRound }[]> {
  return (await readJsonFolder(dir)).map(({ file, value }) => {
    const parsed = ApprovedRoundSchema.safeParse(value);
    if (!parsed.success) throw new Error(`${file} is not an approved round`);
    return { file, spare: parsed.data };
  });
}

export async function readBank(dir: string): Promise<Puzzle[]> {
  return (await readJsonFolder(dir)).map(({ file, value }) => {
    const parsed = PuzzleSchema.safeParse(value);
    if (!parsed.success) throw new Error(`${file} fails the puzzle schema`);
    return parsed.data;
  });
}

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
  | { status: 'refused'; reason: string }
  | { status: 'planned'; plan: SwapPlan & { ok: true } }
  /** Live. `warnings` lists any local record that still needs fixing by hand. */
  | { status: 'swapped'; plan: SwapPlan & { ok: true }; logFile: string; warnings: string[] };

/**
 * Replace one live round. The database goes first, because that's what players see; it's
 * written only if the day is still exactly what was read. Then the local records follow: the
 * bank file, the used spare and the review log.
 */
export async function runKillSwitch(o: KillSwitchOptions): Promise<KillSwitchResult> {
  const [spares, bank, days] = await Promise.all([
    readSpares(o.sparesDir),
    readBank(o.bankDir),
    o.store.getDays([o.date]),
  ]);
  const stored = days.get(o.date);
  const plan = planSwap({
    date: o.date,
    round: o.round,
    stored,
    spares: spares.map((s) => s.spare),
    bank,
    spareId: o.spareId,
    now: o.now,
  });
  if (!plan.ok) return { status: 'refused', reason: plan.reason };
  if (!o.apply) return { status: 'planned', plan };
  if (!o.spareId) return { status: 'refused', reason: 'name the spare to use when applying' };

  if (!(await o.store.replaceDay(o.date, stored, plan.puzzle))) {
    return { status: 'refused', reason: `${o.date} changed while this ran: do a new dry run` };
  }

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
    if (!banked) throw new Error(`${file} doesn't exist`);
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
  return { status: 'swapped', plan, logFile, warnings };
}
