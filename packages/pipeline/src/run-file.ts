import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';

/**
 * Output files of paid runs. Results are saved as they arrive, so a crash keeps what was
 * already paid for; `--resume` reads them back; and a run never replaces earlier results
 * unless it's resuming them. Synchronous, so a result is on disk before the next paid call.
 */

/** Rows as JSONL: one JSON object per line, every line ended. */
export const toJsonl = (rows: unknown[]): string =>
  rows.map((r) => JSON.stringify(r) + '\n').join('');

/**
 * Why a run must not start, or undefined if it may. Check before the first paid call:
 * without `--resume`, the run would replace results that cost money.
 */
export function overwriteProblem(files: string[], resume: boolean): string | undefined {
  if (resume) return undefined;
  const taken = files.filter((f) => existsSync(f) && readFileSync(f, 'utf8').trim());
  if (!taken.length) return undefined;
  return [
    'Stopped before spending anything: this run would replace earlier results in',
    ...taken.map((f) => `  ${f}`),
    'Pass --resume to keep them and do only the rest, or choose another --out.',
  ].join('\n');
}

/** Where a saved result came from: the input items it's about, and the prompts that made it. */
export interface SavedResult {
  inputIds: string[];
  promptVersion?: string;
}

/**
 * Why saved results can't be resumed, or undefined if they can. Another input's results would
 * mix two batches in one file; another prompt version's would be reported as this one's.
 */
export function resumeProblem(
  file: string,
  saved: SavedResult[],
  inputIds: Set<string>,
  promptVersion: string,
): string | undefined {
  const foreign = saved.filter((r) => r.inputIds.some((id) => !inputIds.has(id))).length;
  if (foreign) {
    return [
      `Stopped before spending anything: ${foreign} of ${saved.length} result(s) aren't from this input, in`,
      `  ${file}`,
      'Check the input file, or choose another --out.',
    ].join('\n');
  }
  const versions = saved.flatMap((r) => (r.promptVersion ? [r.promptVersion] : []));
  const others = [...new Set(versions)].filter((v) => v !== promptVersion);
  if (others.length) {
    return [
      `Stopped before spending anything: this run uses the ${promptVersion} prompts, but ${others.join(' and ')} made`,
      `  ${file}`,
      'Pass the same --prompts, or choose another --out.',
    ].join('\n');
  }
  return undefined;
}

/** End the script with a message if there's a problem. */
export function stopOn(problem: string | undefined): void {
  if (!problem) return;
  console.error(problem);
  process.exit(1);
}

/**
 * The rows an earlier run saved; none if the file doesn't exist. A last line cut off by a
 * crash is skipped with a warning. Any other bad line throws, so nothing is dropped silently.
 */
export function readRows<T>(
  file: string,
  schema: z.ZodType<T>,
  warn: (message: string) => void = console.warn,
): T[] {
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, 'utf8').split('\n');
  const rows: T[] = [];
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      // Every complete line ends in a newline, so only a cut-off one can be the last item.
      if (i < lines.length - 1) throw new Error(`${file} line ${i + 1} isn't valid JSON`);
      warn(`Skipped the last line of ${file}: it was cut off`);
      continue;
    }
    const row = schema.safeParse(json);
    if (!row.success) throw new Error(`${file} line ${i + 1}: ${z.prettifyError(row.error)}`);
    rows.push(row.data);
  }
  return rows;
}

/** Replace a file in one step, so a crash leaves the old version or the new one, never half. */
export function replaceFile(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const partial = `${file}.partial`;
  writeFileSync(partial, text);
  renameSync(partial, file);
}

/** Start an output file with the rows being kept. Returns the function that adds one more. */
export function startRows(file: string, kept: unknown[]): (row: unknown) => void {
  replaceFile(file, toJsonl(kept));
  return (row) => appendFileSync(file, toJsonl([row]));
}
