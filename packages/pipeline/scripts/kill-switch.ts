/**
 * Kill switch: replace a live round with an approved spare (PRD F15, ADR 0015), or leave it up
 * with a correction. Either way everyone who answered it gets the point and a note (ADR 0021).
 *
 *   pnpm kill-switch --date 2027-01-15 --round 2 --reason "lie is true" \
 *                    --note "Card 3 was true after all."                     # dry run
 *   … --spare <id from the dry run> --apply                                  # swap it
 *   … --keep --apply                                                         # or correct it
 *
 * Options:
 *   --date, --round   the live day and round (1-5) to fix (required)
 *   --reason          why, for the review log (required)
 *   --note            what was wrong, as players will read it: full sentences (required)
 *   --spare           the spare's id; needed to apply a swap, so you've read what goes live
 *   --keep            don't swap: the round stays up, and every answer gets the point
 *   --apply           write to the live database; otherwise only show the plan
 *   --bank, --spares, --log   fibble-content folders (default: bank, spares, review-log)
 *
 * Connects as fibble_publisher via DATABASE_URL_PUBLISHER, through `op run`. It prints
 * answers, so never run it in CI.
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { connect, PuzzleStore, readSecret } from '@fibble/db';
import type { Round } from '@fibble/shared';
import { z } from 'zod';
import { runKillSwitch } from '../src/kill-switch/run';

const base = process.env.INIT_CWD ?? process.cwd();
const { values } = parseArgs({
  options: {
    date: { type: 'string' },
    round: { type: 'string' },
    reason: { type: 'string' },
    note: { type: 'string' },
    keep: { type: 'boolean', default: false },
    spare: { type: 'string' },
    apply: { type: 'boolean', default: false },
    bank: { type: 'string', default: 'bank' },
    spares: { type: 'string', default: 'spares' },
    log: { type: 'string', default: 'review-log' },
  },
});
const parsed = z
  .object({
    date: z.string(),
    round: z.coerce.number().int().min(1).max(5),
    reason: z.string().trim().min(1),
    note: z.string().trim().min(1),
    keep: z.boolean(),
    spare: z.string().optional(),
    apply: z.boolean(),
    bank: z.string(),
    spares: z.string(),
    log: z.string(),
  })
  .safeParse(values);
if (!parsed.success) {
  console.error(
    'Usage: pnpm kill-switch --date YYYY-MM-DD --round 1-5 --reason "…" --note "…" ' +
      '[--spare <id> | --keep] [--apply]',
  );
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}
const args = parsed.data;

const show = (title: string, r: Round) => {
  console.log(`\n${title}`);
  r.statements.forEach((s, i) =>
    console.log(`  ${i + 1}. ${i === r.lieIndex ? 'FIB ' : 'TRUE'}  ${s.text}`),
  );
};

/** Last words after a change: what to commit, and anything left to fix. */
function finish(warnings: string[]): never {
  console.log('  Commit the changes in bank/, spares/ and review-log/.');
  for (const w of warnings) console.error(`  ! Fix by hand: ${w}`);
  process.exit(warnings.length ? 1 : 0);
}

const result = await runKillSwitch({
  store: new PuzzleStore(connect(readSecret('DATABASE_URL_PUBLISHER'))),
  bankDir: resolve(base, args.bank),
  sparesDir: resolve(base, args.spares),
  logDir: resolve(base, args.log),
  date: args.date,
  round: args.round,
  spareId: args.spare,
  keep: args.keep,
  reason: args.reason,
  note: args.note,
  apply: args.apply,
  now: new Date(),
});

for (const n of result.notices) console.error(`! ${n}`);
if (result.status === 'refused') {
  console.error(`✗ Nothing changed: ${result.reason}`);
  process.exit(1);
}
if (result.status === 'finished') {
  show(`${args.date} round ${args.round}, live now:`, result.live);
  console.log('\n✓ This was already live; its records are now finished.');
  finish(result.warnings);
}
const { plan } = result;
show(`${args.date} round ${args.round} (${plan.before.category}), live now:`, plan.before);
if (plan.spare) {
  show(`Spare ${plan.spare.roundId}, approved by ${plan.spare.reviewedBy}:`, plan.spare.round);
} else {
  console.log('\nThis round stays up, and every answer to it gets the point.');
}
console.log(`\nEveryone who answered it gets the point, and reads: ${args.note}`);
if (result.status === 'unknown') {
  console.error(
    `\n✗ The connection failed (${result.error}), so the change may or may not be live.`,
  );
  console.error('  Run the same command again: it finishes the job if it is live, or retries it.');
  console.error(
    `  Its record is saved in ${result.logFile}. Delete that if you give up on the change.`,
  );
  process.exit(1);
}
if (result.status === 'planned') {
  if (plan.spare) {
    console.log(`\nDRY RUN: nothing changed. ${plan.otherSpares} other usable spare(s).`);
    console.log(`To swap, run the same command with: --spare ${plan.spare.roundId} --apply`);
  } else {
    console.log('\nDRY RUN: nothing changed. To correct it, run the same command with: --apply');
  }
} else {
  console.log(
    plan.spare
      ? `\n✓ Swapped and live. ${plan.otherSpares} usable spare(s) left in this category.`
      : '\n✓ The correction is live.',
  );
  console.log(`  review log → ${result.logFile}`);
  finish(result.warnings);
}
