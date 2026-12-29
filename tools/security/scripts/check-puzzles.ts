/**
 * Fail if a real puzzle could be committed to this public repo (CLAUDE.md rule 2).
 *
 *   pnpm check:puzzles            # tracked + untracked, non-ignored JSON and JSONL files
 *   pnpm check:puzzles --staged   # only what the next commit contains (pre-commit hook)
 *
 * Exit code 1 on any finding. It prints file names only, never what's in them.
 */
import { parseArgs } from 'node:util';
import { realPuzzleFiles } from '../src/puzzles';
import { gitRoot } from '../src/sources';

const { values } = parseArgs({ options: { staged: { type: 'boolean', default: false } } });

// pnpm runs package scripts from the package folder; INIT_CWD is where the user ran it.
const root = gitRoot(process.env.INIT_CWD ?? process.cwd());
const found = await realPuzzleFiles(root, { staged: values.staged });

if (found.length) {
  console.error(`✗ ${found.length} file(s) with real puzzle content in ${root}:`);
  for (const name of found) console.error(`  ${name}`);
  console.error('\nReal puzzles belong in fibble-content. Samples need "sample": true.');
  process.exit(1);
}
console.log(`✓ no real puzzles in ${values.staged ? 'staged' : 'repo'} files in ${root}`);
