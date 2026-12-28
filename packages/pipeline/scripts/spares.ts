/**
 * Spare rounds for the kill switch (ADR 0015). Free: no API calls, no database.
 *
 *   pnpm spares                                             # how many usable spares there are
 *   pnpm spares --approved out/approved.jsonl --dry-run     # what would be set aside
 *   pnpm spares --approved out/approved.jsonl               # top up to 2 per category
 *
 * Options: --per-category (default 2), --bank, --spares, --log (default: bank, spares,
 * review-log). The log lists the rounds the kill switch removed, which are never set aside.
 * Run it before build-days if you want to keep spares back from a small batch.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { readBank, readRemovedRounds, readSpares } from '../src/kill-switch/run';
import { countSpares, inUse, pickSpares, spareFileName } from '../src/kill-switch/swap';
import { ApprovedRoundSchema } from '../src/review/schemas';

const base = process.env.INIT_CWD ?? process.cwd();
const { values } = parseArgs({
  options: {
    approved: { type: 'string' },
    bank: { type: 'string', default: 'bank' },
    spares: { type: 'string', default: 'spares' },
    log: { type: 'string', default: 'review-log' },
    'per-category': { type: 'string', default: '2' },
    'dry-run': { type: 'boolean', default: false },
  },
});
const perCategory = z.coerce.number().int().min(1).max(20).parse(values['per-category']);
const sparesDir = resolve(base, values.spares);
const used = inUse(
  await readBank(resolve(base, values.bank)),
  await readRemovedRounds(resolve(base, values.log)),
);
const spares = (await readSpares(sparesDir)).map((s) => s.spare);

if (values.approved) {
  const approved = (await readFile(resolve(base, values.approved), 'utf8'))
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => ApprovedRoundSchema.parse(JSON.parse(l)));
  const picks = pickSpares(approved, spares, used, perCategory);
  if (!values['dry-run']) {
    await mkdir(sparesDir, { recursive: true });
    for (const p of picks) {
      const file = join(sparesDir, spareFileName(p));
      await writeFile(file, JSON.stringify(p, null, 2) + '\n', { flag: 'wx' });
    }
  }
  spares.push(...picks);
  console.log(
    `${values['dry-run'] ? 'DRY RUN: would set' : '✓ Set'} aside ${picks.length} round(s)`,
  );
}
for (const [category, n] of countSpares(spares, used)) {
  console.log(`  ${n < perCategory ? '!' : '✓'} ${category}: ${n} usable`);
}
