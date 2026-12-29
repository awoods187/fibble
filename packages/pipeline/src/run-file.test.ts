import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  overwriteProblem,
  readRows,
  replaceFile,
  resumeProblem,
  startRows,
  stopOn,
  toJsonl,
} from './run-file';

const Row = z.strictObject({ id: z.string() });
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'run-file-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('toJsonl', () => {
  it('ends every line, and writes nothing for no rows', () => {
    expect(toJsonl([{ id: 'a' }, { id: 'b' }])).toBe('{"id":"a"}\n{"id":"b"}\n');
    expect(toJsonl([])).toBe('');
  });
});

describe('overwriteProblem', () => {
  it('names every file that already holds results, and how to go on', () => {
    const [full, empty, missing] = ['full', 'empty', 'missing'].map((f) => join(dir, f)) as [
      string,
      string,
      string,
    ];
    writeFileSync(full, '{"id":"a"}\n');
    writeFileSync(empty, '\n');
    const problem = overwriteProblem([full, empty, missing], false);
    expect(problem).toContain(full);
    expect(problem).toContain('--resume');
    expect(problem).not.toContain(empty);
    expect(problem).not.toContain(missing);
  });

  it('allows a new or empty file, and any file with --resume', () => {
    const file = join(dir, 'out.jsonl');
    expect(overwriteProblem([file], false)).toBeUndefined();
    writeFileSync(file, '');
    expect(overwriteProblem([file], false)).toBeUndefined();
    writeFileSync(file, '{"id":"a"}\n');
    expect(overwriteProblem([file], true)).toBeUndefined();
  });
});

describe('resumeProblem', () => {
  const input = new Set(['a', 'b']);
  const check = (saved: Parameters<typeof resumeProblem>[1]) =>
    resumeProblem('out.jsonl', saved, input, 'v2');

  it("allows this input's results from the same prompts", () => {
    expect(check([])).toBeUndefined();
    expect(check([{ inputIds: ['a', 'b'], promptVersion: 'v2' }, { inputIds: ['b'] }])).toBe(
      undefined,
    );
  });

  it('refuses results from another input, saying how many', () => {
    const problem = check([{ inputIds: ['a'] }, { inputIds: ['a', 'z'] }]);
    expect(problem).toMatch(/1 of 2 result\(s\) aren't from this input/);
    expect(problem).toContain('out.jsonl');
  });

  it('refuses results made with other prompts, naming both versions', () => {
    const problem = check([
      { inputIds: ['a'], promptVersion: 'v1' },
      { inputIds: ['b'], promptVersion: 'v2' },
    ]);
    expect(problem).toMatch(/this run uses the v2 prompts, but v1 made/);
  });
});

describe('stopOn', () => {
  it('ends the script with the problem, and does nothing without one', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stopOn(undefined);
    expect(exit).not.toHaveBeenCalled();
    stopOn('wrong file');
    expect(error).toHaveBeenCalledWith('wrong file');
    expect(exit).toHaveBeenCalledWith(1);
    vi.restoreAllMocks();
  });
});

describe('readRows', () => {
  it('reads saved rows, and none from a file that does not exist', () => {
    const file = join(dir, 'out.jsonl');
    expect(readRows(file, Row)).toEqual([]);
    writeFileSync(file, '{"id":"a"}\n\n{"id":"b"}\n');
    expect(readRows(file, Row)).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('skips a last line cut off by a crash, and says so', () => {
    const file = join(dir, 'out.jsonl');
    writeFileSync(file, '{"id":"a"}\n{"id":"b');
    const warn = vi.fn();
    expect(readRows(file, Row, warn)).toEqual([{ id: 'a' }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cut off'));
  });

  it('throws on any other bad line, naming it', () => {
    const file = join(dir, 'out.jsonl');
    writeFileSync(file, '{"id":"a"}\n{"id":\n{"id":"c"}\n');
    expect(() => readRows(file, Row)).toThrow(/line 2 isn't valid JSON/);
    writeFileSync(file, '{"id":"a"}\n{"other":1}\n');
    expect(() => readRows(file, Row)).toThrow(/line 2/);
  });
});

describe('replaceFile and startRows', () => {
  it('replaces the whole file, creating its folder, and leaves no partial file', () => {
    const file = join(dir, 'new', 'out.jsonl');
    replaceFile(file, 'one\n');
    replaceFile(file, 'two\n');
    expect(readFileSync(file, 'utf8')).toBe('two\n');
    expect(existsSync(`${file}.partial`)).toBe(false);
  });

  it('keeps the given rows and saves each new one at once', () => {
    const file = join(dir, 'out.jsonl');
    writeFileSync(file, '{"id":"a"}\n{"id":"cut');
    const add = startRows(file, [{ id: 'a' }]);
    expect(readFileSync(file, 'utf8')).toBe('{"id":"a"}\n');
    add({ id: 'b' });
    expect(readRows(file, Row)).toEqual([{ id: 'a' }, { id: 'b' }]);
  });
});
