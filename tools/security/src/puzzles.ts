import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { committableFiles } from './sources';

/**
 * Finds real puzzles that could be committed here (CLAUDE.md rule 2). Only a test uses it, never
 * `check:secrets`: the private repo runs that command on itself, and is full of real puzzles.
 *
 * It goes by shape rather than `PuzzleSchema`, so a puzzle with a mistake in it still counts.
 */

/** `.json` and `.jsonl`, plus the half-written `.json.tmp` and `.jsonl.partial` a crash leaves. */
const DATA_FILE = /\.(?:jsonl?|ndjson)(?:\.|$)/i;

/** Keys that only appear next to an answer: in rounds, lies, and the pipeline's records of them. */
const ANSWER_KEYS = ['lie', 'lieId', 'lieIndex', 'lieNote'];

/** The same signs, for text that isn't valid JSON. */
const PUZZLE_KEY = /"(?:lie|lieId|lieIndex|lieNote|statements|expansion)"\s*:/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A round, a lie or a truth, whatever else is missing or wrong. */
function isPuzzlePart(o: Record<string, unknown>): boolean {
  return (
    ANSWER_KEYS.some((key) => key in o) ||
    ('text' in o && 'expansion' in o) ||
    (Array.isArray(o.statements) && o.statements.length > 0)
  );
}

/** True if there's puzzle content anywhere in `value`, outside an object marked `sample: true`. */
export function holdsRealPuzzle(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(holdsRealPuzzle);
  if (!isObject(value) || value.sample === true) return false;
  return isPuzzlePart(value) || Object.values(value).some(holdsRealPuzzle);
}

/** Never lets the parse error out: its message quotes the text, and CI logs are public. */
function parse(text: string): { value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
}

/** The same for a file's text: JSON, JSONL, or either with a syntax error in it. */
export function textHoldsRealPuzzle(text: string): boolean {
  const whole = parse(text);
  if (whole) return holdsRealPuzzle(whole.value);
  return text.split('\n').some((line) => {
    const row = parse(line);
    return row ? holdsRealPuzzle(row.value) : PUZZLE_KEY.test(line);
  });
}

/** Committable JSON and JSONL files with a real puzzle in them. Names only, safe for CI logs. */
export async function realPuzzleFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const name of committableFiles(root)) {
    if (!DATA_FILE.test(name)) continue;
    // A tracked file deleted in the working tree has nothing left to read.
    const text = await readFile(join(root, name), 'utf8').catch(() => '');
    if (textHoldsRealPuzzle(text)) found.push(name);
  }
  return found;
}
