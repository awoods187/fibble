import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { holdsRealPuzzle, realPuzzleFiles, textHoldsRealPuzzle } from './puzzles';

// Nonsense in the shape of a puzzle. Never paste a real one here.
const card = (n: number) => ({ text: `Made-up statement ${n}.` });
const truth = (n: number) => ({ ...card(n), expansion: 'More.', source: { title: 'Nowhere' } });
const round = {
  category: 'History',
  difficulty: 2,
  statements: [card(1), truth(2), truth(3)],
  lieIndex: 0,
  lieNote: 'Made up.',
};
const day = { date: '2099-01-01', puzzleNumber: 999, rounds: [round, round, round, round, round] };
const approved = { roundId: 'r1', round, truthIds: ['a', 'b'], lieId: 'c', reviewedBy: 'Nobody' };

describe('holdsRealPuzzle', () => {
  it.each<[string, unknown]>([
    ['a full day', day],
    ['a day marked as not a sample', { ...day, sample: false }],
    ['a day with the wrong kind of mark', { ...day, sample: 'true' }],
    ['a day with too few rounds and no number', { date: 'soon', rounds: [round] }],
    ['a day as players see it, with no answers', { rounds: [{ statements: [card(1), card(2)] }] }],
    ['a round with no answer', { ...round, lieIndex: undefined, lieNote: undefined }],
    ['a round on its own', round],
    ['an approved round or a spare', approved],
    ['a kill switch record', { date: '2099-01-01', removed: approved, replacement: approved }],
    ['a list with a real day after a sample', [{ ...day, sample: true }, day]],
    ['a generated lie', { accepted: [{ ...card(1), lieNote: 'Made up.' }] }],
    ['a checked lie', { lie: card(1), passed: true }],
    ['a truth', truth(1)],
    ['a lie waiting to be checked', { id: 'a', category: 'History', ...card(1) }],
    ['a real golden set', { version: 'v3', items: [{ category: 'History', ...card(1) }] }],
  ])('spots %s', (_, value) => {
    // Through JSON, as in a file: this also drops the keys set to undefined.
    expect(holdsRealPuzzle(JSON.parse(JSON.stringify(value)))).toBe(true);
  });

  it.each<[string, unknown]>([
    ['a sample day', { ...day, sample: true }],
    ['a list of sample days', [{ ...day, sample: true }]],
    [
      'the example golden set',
      { version: 'example-v1', items: [{ category: 'History', ...card(1), expected: 'lie' }] },
    ],
    [
      'an eval report, which is only numbers',
      {
        version: 'v3',
        labels: { truth: { supported: 9 }, lie: { supported: 0 } },
        misses: [{ id: 'a', expected: 'lie', label: 'supported', passed: false, why: 'label' }],
      },
    ],
    ['a package file', { name: 'x', scripts: { test: 'vitest run' }, files: ['a'] }],
    ['a plain value', null],
  ])('passes %s', (_, value) => {
    expect(holdsRealPuzzle(value)).toBe(false);
  });
});

describe('textHoldsRealPuzzle', () => {
  it('reads every line of JSONL', () => {
    const sample = JSON.stringify({ ...day, sample: true });
    expect(textHoldsRealPuzzle(`${sample}\n${sample}\n`)).toBe(false);
    expect(textHoldsRealPuzzle(`${sample}\n\n${JSON.stringify(approved)}\n`)).toBe(true);
  });

  it('still spots a puzzle in JSON that does not parse', () => {
    const pretty = JSON.stringify(day, null, 2);
    expect(textHoldsRealPuzzle(pretty.slice(0, -2))).toBe(true);
    expect(textHoldsRealPuzzle(`${JSON.stringify(approved).slice(0, -5)}`)).toBe(true);
  });

  it('passes JSON with comments, and empty files', () => {
    expect(textHoldsRealPuzzle('{\n  // a note\n  "strict": true\n}\n')).toBe(false);
    expect(textHoldsRealPuzzle('')).toBe(false);
  });
});

describe('realPuzzleFiles', () => {
  let dir: string;
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args]);
  const put = (name: string, value: unknown) => writeFile(join(dir, name), JSON.stringify(value));
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fibble-puzzles-'));
    git('init', '-q');
    await mkdir(join(dir, 'bank'));
    await writeFile(join(dir, '.gitignore'), 'bank/\n');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('names files that could be committed, tracked or not, and nothing about what is in them', async () => {
    await put('tracked.json', day);
    git('add', 'tracked.json');
    await put('untracked.jsonl', approved);
    await put('half-written.json.tmp', day);
    await put('sample.json', { ...day, sample: true });
    await put('notes.txt', day);
    expect((await realPuzzleFiles(dir)).sort()).toEqual([
      'half-written.json.tmp',
      'tracked.json',
      'untracked.jsonl',
    ]);
  });

  it('checks the staged version, which is what a commit takes', async () => {
    await put('deleted.json', day);
    await put('changed.json', day);
    git('add', '.');
    await rm(join(dir, 'deleted.json'));
    await put('changed.json', {});
    expect((await realPuzzleFiles(dir)).sort()).toEqual(['changed.json', 'deleted.json']);
  });

  it('can check only the next commit, whatever else is lying around', async () => {
    await put('committed.json', day);
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x', '--no-verify');
    await put('untracked.json', day);
    await put('fixed-later.json', day);
    await put('broken-later.json', {});
    git('add', 'fixed-later.json', 'broken-later.json');
    await put('fixed-later.json', {});
    await put('broken-later.json', day);
    expect(await realPuzzleFiles(dir, { staged: true })).toEqual(['fixed-later.json']);
  });

  it('skips an ignored file until someone forces it in', async () => {
    await put('bank/2099-01-01.json', day);
    expect(await realPuzzleFiles(dir)).toEqual([]);
    git('add', '-f', 'bank/2099-01-01.json');
    expect(await realPuzzleFiles(dir)).toEqual(['bank/2099-01-01.json']);
  });
});
