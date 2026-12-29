import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ReportReasonSchema } from '@fibble/shared';
import { describe, expect, it } from 'vitest';
import { checkRole, problems, type RoleReport } from './check';
import { connect, MissingSecretError, readSecret } from './connect';
import { ReportStore } from './reports';
import { PuzzleStore, type Row, type Sql } from './store';

const SAMPLE = resolve(import.meta.dirname, '../../../content-example/2026-11-24.json');

/** A fake SQL function: records each query and answers from a queue. */
function fakeSql(answers: Row[][]) {
  const calls: { text: string; values: unknown[] }[] = [];
  const sql: Sql = async (strings, ...values) => {
    calls.push({ text: strings.join('$').replace(/\s+/g, ' ').trim(), values });
    return answers.shift() ?? [];
  };
  return { sql, calls };
}

describe('PuzzleStore', () => {
  it('reads a puzzle by date as a bind parameter, and re-validates it', async () => {
    const puzzle = JSON.parse(await readFile(SAMPLE, 'utf8'));
    const { sql, calls } = fakeSql([[{ puzzle }]]);
    const got = await new PuzzleStore(sql).getPuzzle('2026-11-24');
    expect(got?.date).toBe('2026-11-24');
    expect(calls[0]).toEqual({
      text: 'SELECT puzzle FROM puzzles WHERE date = $::date',
      values: ['2026-11-24'],
    });
  });

  it('returns null for a missing day', async () => {
    const { sql } = fakeSql([[]]);
    expect(await new PuzzleStore(sql).getPuzzle('2026-01-01')).toBeNull();
  });

  it('refuses a stored puzzle that fails the schema', async () => {
    const { sql } = fakeSql([[{ puzzle: { date: '2026-11-24', rounds: [] } }]]);
    await expect(new PuzzleStore(sql).getPuzzle('2026-11-24')).rejects.toThrow(/fails the schema/);
  });

  it('lists dates as plain YYYY-MM-DD text, never Date objects', async () => {
    const { sql } = fakeSql([[{ date: '2026-11-24' }, { date: '2026-11-25' }]]);
    expect(await new PuzzleStore(sql).listDates()).toEqual(['2026-11-24', '2026-11-25']);
    const bad = fakeSql([[{ date: new Date('2026-11-24') }]]);
    await expect(new PuzzleStore(bad.sql).listDates()).rejects.toThrow(/Unexpected date/);
  });

  it('reads puzzle numbers without the puzzles', async () => {
    const { sql, calls } = fakeSql([[{ date: '2026-11-24', number: 1 }]]);
    const dates = ['2026-11-24', '2026-11-25'];
    expect(await new PuzzleStore(sql).puzzleNumbers(dates)).toEqual(new Map([['2026-11-24', 1]]));
    expect(calls[0]?.text).not.toMatch(/SELECT .*\bpuzzle\b(?!->>)/);
    expect(calls[0]?.values).toEqual([dates]);
  });

  it('finds which days have had a round corrected', async () => {
    const { sql, calls } = fakeSql([[{ date: '2026-11-24' }]]);
    const dates = ['2026-11-24', '2026-11-25'];
    expect(await new PuzzleStore(sql).correctedDates(dates)).toEqual(['2026-11-24']);
    expect(calls[0]?.values).toEqual([dates]);
  });

  it('finds the last published date before a day, or null', async () => {
    const { sql, calls } = fakeSql([[{ date: '2026-11-22' }], [{ date: null }]]);
    const store = new PuzzleStore(sql);
    expect(await store.previousDate('2026-11-25')).toBe('2026-11-22');
    expect(calls[0]?.text).toMatch(/max\(date\).* FROM puzzles WHERE date < \$::date$/);
    expect(calls[0]?.values).toEqual(['2026-11-25']);
    expect(await store.previousDate('2026-11-22')).toBeNull();
  });

  it('upserts a day with the puzzle as a JSON parameter, never spliced into SQL', async () => {
    const { sql, calls } = fakeSql([[]]);
    const puzzle = JSON.parse(await readFile(SAMPLE, 'utf8'));
    await new PuzzleStore(sql).upsert({ date: '2026-11-24', puzzle });
    expect(calls[0]?.text).toMatch(
      /^INSERT INTO puzzles \(date, puzzle\) VALUES \(\$::date, \$::jsonb\) ON CONFLICT \(date\) DO UPDATE/,
    );
    expect(calls[0]?.values).toEqual(['2026-11-24', JSON.stringify(puzzle)]);
  });

  it('replaces a day only if it is unchanged', async () => {
    const puzzle = JSON.parse(await readFile(SAMPLE, 'utf8'));
    const { sql, calls } = fakeSql([[{ date: '2026-11-24' }], []]);
    const store = new PuzzleStore(sql);
    expect(await store.replaceDay('2026-11-24', { old: 1 }, puzzle)).toBe(true);
    expect(await store.replaceDay('2026-11-24', { old: 1 }, puzzle)).toBe(false);
    expect(calls[0]?.text).toContain('WHERE date = $::date AND puzzle = $::jsonb');
    expect(calls[0]?.values).toEqual([JSON.stringify(puzzle), '2026-11-24', '{"old":1}']);
  });

  it('fetches several days at once, and nothing for an empty list', async () => {
    const { sql, calls } = fakeSql([[{ date: '2026-11-24', puzzle: { x: 1 } }]]);
    const store = new PuzzleStore(sql);
    expect([...(await store.getDays(['2026-11-24', '2026-11-25']))]).toEqual([
      ['2026-11-24', { x: 1 }],
    ]);
    expect(await store.getDays([])).toEqual(new Map());
    expect(calls).toHaveLength(1);
  });
});

describe('ReportStore', () => {
  it('inserts with bind parameters and never reads back (the role has no SELECT)', async () => {
    const { sql, calls } = fakeSql([[]]);
    const statement = "Robert'); DROP TABLE reports;--";
    await new ReportStore(sql).add({
      date: '2026-11-24',
      round: 2,
      card: 0,
      reason: 'offensive',
      statement,
    });
    expect(calls).toEqual([
      {
        text: 'INSERT INTO reports (date, round, card, reason, statement) VALUES ($::date, $, $, $, $)',
        values: ['2026-11-24', 2, 0, 'offensive', statement],
      },
    ]);
  });

  it('has a migration whose reasons match the schema', async () => {
    const file = resolve(import.meta.dirname, '../migrations/0002_reports.sql');
    const list = /reason IN \(([^)]*)\)/.exec(await readFile(file, 'utf8'))?.[1];
    expect(list?.split(',').map((s) => s.trim().replaceAll("'", ''))).toEqual(
      ReportReasonSchema.options,
    );
  });
});

describe('connect', () => {
  it.each(['nonsense hunter2', 'postgresql://u:hunter2@', 'postgresql://u:hunt/er2@h:x/db'])(
    'never repeats a malformed connection string (%#)',
    (url) => {
      let message = '';
      try {
        connect(url);
      } catch (e) {
        message = String(e);
      }
      expect(message).toMatch(/not a valid postgresql/);
      expect(message).not.toMatch(/hunt/);
    },
  );

  it('accepts a normal one', () => {
    expect(connect('postgresql://u:password@h/db?sslmode=require')).toBeTypeOf('function');
  });
});

describe('readSecret', () => {
  it('returns a set value', () => {
    expect(readSecret('X', { X: ' postgresql://u:password@h/db ' })).toBe(
      'postgresql://u:password@h/db',
    );
  });

  it('fails clearly when unset or an unresolved 1Password reference', () => {
    expect(() => readSecret('X', {})).toThrow(MissingSecretError);
    expect(() => readSecret('X', { X: 'op://Private/item/field' })).toThrow(/op run/);
  });
});

describe('role checks', () => {
  const report = (over: Partial<RoleReport> = {}): RoleReport => ({
    role: 'fibble_reader',
    database: 'neondb',
    tableExists: true,
    privileges: { select: true, insert: false, update: false, delete: false },
    days: 0,
    reports: { select: false, insert: true, update: false, delete: false },
    ...over,
  });

  it('passes a correctly limited reader and publisher', () => {
    expect(problems(report(), 'fibble_reader')).toEqual([]);
    const publisher = report({
      role: 'fibble_publisher',
      privileges: { select: true, insert: true, update: true, delete: false },
      reports: { select: false, insert: false, update: false, delete: false },
    });
    expect(problems(publisher, 'fibble_publisher')).toEqual([]);
  });

  it('flags a reader that can write, a publisher that can delete, and the wrong role', () => {
    expect(
      problems(
        report({ privileges: { select: true, insert: true, update: false, delete: false } }),
        'fibble_reader',
      ),
    ).toEqual(['INSERT is allowed; it should not be']);
    const deleter = report({
      role: 'fibble_publisher',
      privileges: { select: true, insert: true, update: true, delete: true },
      reports: null,
    });
    expect(problems(deleter, 'fibble_publisher')).toEqual(['DELETE is allowed; it should not be']);
    expect(problems(report({ role: 'neondb_owner' }), 'fibble_reader')[0]).toBe(
      'connected as neondb_owner, expected fibble_reader',
    );
  });

  it('reads role, table and privileges from the database', async () => {
    const { sql } = fakeSql([
      [{ role: 'fibble_reader', database: 'neondb', table_exists: true, reports_exists: true }],
      [{ select: true, insert: false, update: false, delete: false }],
      [{ days: 3 }],
      [{ select: false, insert: true, update: false, delete: false }],
    ]);
    expect(await checkRole(sql)).toEqual(report({ days: 3 }));
  });

  it('flags an app role that can read reports, or a missing reports table', () => {
    const open = { select: true, insert: true, update: false, delete: false };
    expect(problems(report({ reports: open }), 'fibble_reader')).toEqual([
      'on reports, SELECT is allowed; it should not be',
    ]);
    expect(problems(report({ reports: null }), 'fibble_reader')).toEqual([
      'the reports table does not exist (run migrations/0002_reports.sql)',
    ]);
  });

  it('reports a missing table without querying it', async () => {
    const { sql, calls } = fakeSql([
      [{ role: 'fibble_reader', database: 'neondb', table_exists: false }],
    ]);
    const r = await checkRole(sql);
    expect(r.tableExists).toBe(false);
    expect(calls).toHaveLength(1);
    expect(problems(r, 'fibble_reader')).toContain(
      'the puzzles table does not exist (run migrations/0001_puzzles.sql)',
    );
  });
});
