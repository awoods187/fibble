import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Puzzle, PuzzleSchema, type Round, roundFingerprint } from '@fibble/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ApprovedRound } from '../review/schemas';
import {
  type KillSwitchOptions,
  readBank,
  readRemovedRounds,
  readSpares,
  runKillSwitch,
} from './run';
import {
  countSpares,
  inUse,
  pickSpares,
  planKeep,
  planSwap,
  spareFileName,
  withCorrection,
} from './swap';

const EXAMPLE = resolve(import.meta.dirname, '../../../../content-example');
const DATE = '2026-11-24';
const NOW = new Date('2026-11-24T12:00:00Z');

/** A sample day standing in for a real one. */
async function day(date = DATE): Promise<Puzzle> {
  const raw = JSON.parse(await readFile(join(EXAMPLE, '2026-11-24.json'), 'utf8'));
  delete raw.sample;
  return PuzzleSchema.parse({ ...raw, date });
}

/** An approved round whose words and articles appear nowhere else. */
function spare(id: string, category: Round['category']): ApprovedRound {
  const text = (k: number) =>
    Array.from({ length: 9 }, (_, i) => `${id}word${'abc'[k]}${'abcdefghi'[i]}`)
      .join(' ')
      .padEnd(90, 'x')
      .slice(0, 150);
  const truth = (k: number) => ({
    text: text(k),
    expansion: 'One plain sentence.',
    source: { title: `${id}-${k}`, url: 'https://en.wikipedia.org/wiki/X', revisionId: 1 },
  });
  return {
    roundId: id,
    round: {
      category,
      difficulty: 3,
      statements: [truth(0), { text: text(1) }, truth(2)],
      lieIndex: 1,
      lieNote: 'It sounds plausible.',
    },
    truthIds: [`${id}-a`, `${id}-c`],
    lieId: `${id}-b`,
    sourceTitles: [`${id}-0`, `${id}-2`],
    reviewSetId: 'set',
    reviewedBy: 'Andy',
    reviewedAt: '2026-11-23T00:00:00Z',
  };
}
const HISTORY = 'History';
const SCIENCE = 'Science & Nature';
const NOTE = 'Card 3 was true after all.';

describe('planSwap', () => {
  const base = async () => ({
    date: DATE,
    round: 2,
    note: NOTE,
    stored: (await day()) as unknown,
    spares: [spare('hist', HISTORY), spare('sci', SCIENCE), spare('scib', SCIENCE)],
    bank: [await day()],
    removed: [] as Round[],
    now: NOW,
  });

  it('replaces only the named round, with a spare from its category', async () => {
    const input = await base();
    const plan = planSwap(input);
    if (!plan.ok) throw new Error(plan.reason);
    const live = await day();
    expect(plan.spare.roundId).toBe('sci');
    expect(plan.otherSpares).toBe(1);
    expect(plan.before).toEqual(live.rounds[1]);
    expect(plan.puzzle).toEqual({
      ...live,
      rounds: live.rounds.map((r, i) =>
        i === 1
          ? { ...plan.spare.round, corrections: [{ fingerprint: roundFingerprint(r), note: NOTE }] }
          : r,
      ),
    });
  });

  it('keeps the notes for players who answered an even earlier version of the round', async () => {
    const input = await base();
    const first = planSwap(input);
    if (!first.ok) throw new Error(first.reason);
    const second = planSwap({ ...input, stored: first.puzzle, note: 'Wrong again.' });
    if (!second.ok) throw new Error(second.reason);
    expect(second.spare.roundId).toBe('scib');
    expect(second.puzzle.rounds[1]!.corrections).toEqual([
      { fingerprint: roundFingerprint((await day()).rounds[1]!), note: NOTE },
      { fingerprint: roundFingerprint(first.spare.round), note: 'Wrong again.' },
    ]);
  });

  it.each([
    ['', /note can't be used/],
    ['x'.repeat(301), /note can't be used/],
    ['It was about the Nazis.', /note can't be used/],
  ])('refuses the note "%.25s"', async (note, reason) => {
    const no = { ok: false, reason: expect.stringMatching(reason) };
    expect(planSwap({ ...(await base()), note })).toMatchObject(no);
    expect(planKeep({ ...(await base()), note })).toMatchObject(no);
  });

  it('uses the spare it is told to, and refuses one from another category', async () => {
    const input = await base();
    expect(planSwap({ ...input, spareId: 'scib' })).toMatchObject({
      ok: true,
      spare: { roundId: 'scib' },
    });
    expect(planSwap({ ...input, spareId: 'hist' })).toMatchObject({ ok: false });
  });

  it.each([
    ['2026-11-26', /isn't live yet/],
    ['2026-11-14', /is over/],
    ['2026-02-30', /not a real date/],
  ])('refuses %s', async (date, reason) => {
    const plan = planSwap({ ...(await base()), date });
    expect(plan).toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
  });

  it('refuses a day that is missing from the database, or has no usable spare', async () => {
    const input = await base();
    expect(planSwap({ ...input, stored: undefined })).toMatchObject({ ok: false });
    const reused = spare('sci', SCIENCE);
    reused.sourceTitles = [
      (await day()).rounds[0]!.statements.find((s) => s.source)!.source!.title,
    ];
    expect(planSwap({ ...input, spares: [reused] })).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/no usable .* \(1 in spares/),
    });
    expect(planSwap({ ...input, spares: [reused], spareId: 'sci' })).toMatchObject({
      reason: expect.stringMatching(/article already in/),
    });
  });

  it('skips a spare on a banned topic and offers the next one, naming the bad one if told to', async () => {
    const bad = spare('sci', SCIENCE);
    bad.round.lieNote = 'It sounds like something the Nazis did.';
    const input = { ...(await base()), spares: [bad, spare('scib', SCIENCE)] };
    expect(planSwap(input)).toMatchObject({ ok: true, spare: { roundId: 'scib' }, otherSpares: 0 });
    expect(planSwap({ ...input, spareId: 'sci' })).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/spare sci can't be used/),
    });
    expect(countSpares(input.spares, []).get(SCIENCE)).toBe(1);
  });

  it('swaps a round even if the filter now flags another round of the day, and says so', async () => {
    const input = await base();
    const flagged = await day();
    for (const i of [1, 3]) flagged.rounds[i]!.lieNote = 'It sounds like something the Nazis did.';
    expect(planSwap({ ...input, stored: flagged })).toMatchObject({
      ok: true,
      notices: [expect.stringMatching(/^round 4 of this day may need replacing too/)],
    });
  });

  it('never brings back a round that was removed', async () => {
    const input = await base();
    const removed = [spare('sci', SCIENCE).round];
    expect(planSwap({ ...input, removed })).toMatchObject({ ok: true, spare: { roundId: 'scib' } });
    expect(pickSpares(input.spares, [], inUse([], removed), 5).map((s) => s.roundId)).toEqual([
      'hist',
      'scib',
    ]);
  });

  it('refuses a spare on a banned topic', async () => {
    const bad = spare('sci', SCIENCE);
    bad.round.lieNote = 'It sounds like something the Nazis did.';
    expect(planSwap({ ...(await base()), spares: [bad] })).toMatchObject({ ok: false });
  });
});

describe('planKeep', () => {
  it('changes only the round it corrects, and a new note replaces the old one', async () => {
    const live = await day();
    const change = { date: DATE, round: 2, note: NOTE, stored: live as unknown, now: NOW };
    const plan = planKeep(change);
    if (!plan.ok) throw new Error(plan.reason);
    const fingerprint = roundFingerprint(live.rounds[1]!);
    expect(plan.puzzle).toEqual({
      ...live,
      rounds: live.rounds.map((r, i) =>
        i === 1 ? { ...r, corrections: [{ fingerprint, note: NOTE }] } : r,
      ),
    });
    const again = planKeep({ ...change, stored: plan.puzzle, note: 'Clearer.' });
    expect(again).toMatchObject({
      puzzle: { rounds: { 1: { corrections: [{ fingerprint, note: 'Clearer.' }] } } },
    });
    expect(planKeep({ ...change, date: '2026-11-20' })).toMatchObject({ ok: false });
  });
});

describe('pickSpares', () => {
  it('tops up each category, skipping rounds already set aside', () => {
    const existing = [spare('one', HISTORY)];
    const approved = ['one', 'two', 'three'].map((id) => spare(id, HISTORY));
    const picks = pickSpares([...approved, spare('sci', SCIENCE)], existing, [], 2);
    expect(picks.map((p) => p.roundId)).toEqual(['two', 'sci']);
    expect([...countSpares([...existing, ...picks], []).values()]).toEqual([2, 1, 0, 0, 0]);
  });
});

describe('spares that repeat each other', () => {
  it('count once, and are never both set aside', () => {
    const a = spare('one', HISTORY);
    const b = spare('two', HISTORY);
    b.round.statements[0]!.source!.title = 'one-0';
    b.sourceTitles = ['one-0', 'two-2'];
    expect(countSpares([a, b], []).get(HISTORY)).toBe(1);
    expect(pickSpares([a, b], [], [], 2).map((s) => s.roundId)).toEqual(['one']);
    expect(pickSpares([b], [a], [], 2)).toEqual([]);
  });
});

describe('runKillSwitch', () => {
  let dir: string;
  let live: Puzzle;
  let options: KillSwitchOptions;
  let db: unknown;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fibble-kill-'));
    live = await day();
    db = live;
    for (const d of ['bank', 'spares', 'log']) await mkdir(join(dir, d));
    await writeFile(join(dir, 'bank', `${DATE}.json`), JSON.stringify(live));
    const s = spare('sci', SCIENCE);
    await writeFile(join(dir, 'spares', spareFileName(s)), JSON.stringify(s));
    options = {
      store: {
        getDays: async () => new Map([[DATE, db]]),
        replaceDay: async (_d, expected, next) => {
          if (db !== expected) return false;
          db = next;
          return true;
        },
      },
      bankDir: join(dir, 'bank'),
      sparesDir: join(dir, 'spares'),
      logDir: join(dir, 'log'),
      date: DATE,
      round: 2,
      reason: 'lie is true',
      note: NOTE,
      apply: false,
      now: NOW,
      wait: async () => {},
    };
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));
  const banked = async () => JSON.parse(await readFile(join(dir, 'bank', `${DATE}.json`), 'utf8'));

  it('changes nothing in a dry run, or without a named spare', async () => {
    expect((await runKillSwitch(options)).status).toBe('planned');
    expect((await runKillSwitch({ ...options, apply: true })).status).toBe('refused');
    expect(db).toBe(live);
    expect(await banked()).toEqual(live);
    expect(await readSpares(options.sparesDir)).toHaveLength(1);
    expect(await readdir(join(dir, 'log'))).toEqual([]);
  });

  it('swaps the round, then updates the bank, the spares and the review log', async () => {
    const r = await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    if (r.status !== 'live') throw new Error(r.status);
    expect(r.warnings).toEqual([]);
    expect(db).toEqual(r.plan.puzzle);
    expect(await banked()).toEqual(r.plan.puzzle);
    expect(await readSpares(options.sparesDir)).toEqual([]);
    expect(JSON.parse(await readFile(r.logFile, 'utf8'))).toMatchObject({
      date: DATE,
      round: 2,
      reason: 'lie is true',
      note: NOTE,
      removed: live.rounds[1],
      replacement: { roundId: 'sci', reviewedBy: 'Andy' },
    });
  });

  it('writes nothing if the day changed after it was read', async () => {
    options.store.replaceDay = async () => false;
    const r = await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    expect(r).toMatchObject({ status: 'refused', reason: expect.stringMatching(/changed while/) });
    expect(await banked()).toEqual(live);
    expect(await readSpares(options.sparesDir)).toHaveLength(1);
    expect(await readdir(options.logDir)).toEqual([]);
  });

  it('leaves a bank file that already differed alone, and says so', async () => {
    const other = { ...live, puzzleNumber: 99 };
    await writeFile(join(dir, 'bank', `${DATE}.json`), JSON.stringify(other));
    const r = await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    expect(r).toMatchObject({
      status: 'live',
      warnings: [expect.stringMatching(/bank file not updated.*differs from the live day/)],
    });
    expect(await banked()).toEqual(other);
    // The spare stays, so the same command can finish once the bank is fixed.
    await writeFile(join(dir, 'bank', `${DATE}.json`), JSON.stringify(live));
    const again = await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    expect(again).toMatchObject({ status: 'finished', warnings: [] });
    expect(await banked()).toEqual(db);
    expect(await readSpares(options.sparesDir)).toEqual([]);
  });

  it('records the removed round so later runs can exclude it', async () => {
    await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    expect(await readRemovedRounds(options.logDir)).toEqual([live.rounds[1]]);
  });

  it('carries on past unrelated broken files, and says which; building stays strict', async () => {
    await writeFile(join(dir, 'bank', '2027-03-02.json'), '{"half": ');
    await writeFile(join(dir, 'spares', 'broken.json'), '{}');
    const r = await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    expect(r.status).toBe('live');
    expect(r.notices.join()).toMatch(/broken\.json is not an approved round/);
    expect(r.notices.join()).toMatch(/2027-03-02\.json can't be read/);
    await expect(readBank(options.bankDir)).rejects.toThrow(/2027-03-02/);
    await expect(readSpares(options.sparesDir)).rejects.toThrow(/broken/);
  });

  it('refuses to run without a bank folder', async () => {
    const r = await runKillSwitch({
      ...options,
      bankDir: join(dir, 'bnak'),
      apply: true,
      spareId: 'sci',
    });
    expect(r).toMatchObject({ status: 'refused', reason: expect.stringMatching(/no bank folder/) });
    expect(db).toBe(live);
  });

  it('finishes the records if the write went through but its reply was lost', async () => {
    options.store.replaceDay = async (_d, _e, next) => {
      db = next;
      throw new Error('network');
    };
    const r = await runKillSwitch({ ...options, apply: true, spareId: 'sci' });
    expect(r).toMatchObject({ status: 'live', warnings: [] });
    expect(await banked()).toEqual(db);
    expect(await readSpares(options.sparesDir)).toEqual([]);
  });

  const swap = () => runKillSwitch({ ...options, apply: true, spareId: 'sci' });
  const logs = () => readdir(options.logDir);

  it('says why when the database refuses the write, and leaves no record of a swap', async () => {
    options.store.replaceDay = async () => {
      throw Object.assign(new Error('permission denied at postgresql://u:password@h/db'), {
        code: '42501',
      });
    };
    const r = await swap();
    expect(r).toMatchObject({
      status: 'refused',
      reason: 'the database refused the write: permission denied at <connection string>',
    });
    expect(await logs()).toEqual([]);
    expect(await banked()).toEqual(live);
  });

  it.each([undefined, '08006', '57P01', '40003', 'EPIPE'])(
    'never claims nothing changed when only the connection failed (code %s), and can be repeated',
    async (code) => {
      let late: unknown;
      const working = options.store.replaceDay;
      options.store.replaceDay = async (_d, _e, next) => {
        late = next;
        throw Object.assign(new Error('socket closed'), { code });
      };
      expect(await swap()).toMatchObject({ status: 'unknown', error: 'socket closed' });
      expect(await logs()).toHaveLength(1);
      expect(await banked()).toEqual(live);
      expect(await readSpares(options.sparesDir)).toHaveLength(1);

      // The write lands after all. A dry run says so, and the same command finishes the job.
      options.store.replaceDay = working;
      db = JSON.parse(JSON.stringify(late));
      const dry = await runKillSwitch(options);
      expect(dry.notices.join()).toMatch(/already live in this round.*--spare sci --apply/);
      expect(await swap()).toMatchObject({ status: 'finished', warnings: [] });
      expect(await banked()).toEqual(db);
      expect(await readSpares(options.sparesDir)).toEqual([]);
      expect(await readRemovedRounds(options.logDir)).toEqual([live.rounds[1]]);
    },
  );

  it('retries an unknown swap that never landed', async () => {
    const working = options.store.replaceDay;
    options.store.replaceDay = async () => {
      throw new Error('socket closed');
    };
    expect((await swap()).status).toBe('unknown');
    options.store.replaceDay = working;
    options.now = new Date(NOW.getTime() + 60_000);
    expect(await swap()).toMatchObject({ status: 'live', warnings: [] });
    expect(await banked()).toEqual(db);
  });

  it('changes nothing, and leaves no half-written file, if the review log cannot be written', async () => {
    await chmod(options.logDir, 0o500);
    const r = await swap();
    await chmod(options.logDir, 0o700);
    expect(r).toMatchObject({
      status: 'refused',
      reason: expect.stringMatching(/review log can't be written/),
    });
    expect(await logs()).toEqual([]);
    expect(db).toBe(live);
    expect(await readSpares(options.sparesDir)).toHaveLength(1);
  });

  it('refuses to run without a review log folder', async () => {
    options.logDir = join(dir, 'elsewhere');
    expect(await swap()).toMatchObject({
      status: 'refused',
      reason: expect.stringMatching(/no review log folder/),
    });
    expect(db).toBe(live);
  });

  describe('correcting a round that stays up', () => {
    const correct = (more: Partial<KillSwitchOptions> = {}) =>
      runKillSwitch({ ...options, keep: true, apply: true, ...more });
    beforeEach(() => rm(join(dir, 'spares'), { recursive: true }));

    it('needs no spare, updates the bank and records why', async () => {
      expect((await correct({ apply: false })).status).toBe('planned');
      expect(db).toBe(live);
      const r = await correct();
      if (r.status !== 'live') throw new Error(r.status);
      expect(r.warnings).toEqual([]);
      const corrected = live.rounds.map((x, i) => (i === 1 ? withCorrection(x, x, NOTE) : x));
      expect(db).toEqual({ ...live, rounds: corrected });
      expect(await banked()).toEqual(db);
      expect(JSON.parse(await readFile(r.logFile, 'utf8'))).toMatchObject({
        reason: 'lie is true',
        note: NOTE,
        corrected: live.rounds[1],
      });
      // It's still in the bank, so it isn't a removed round.
      expect(await readRemovedRounds(options.logDir)).toEqual([]);
    });

    it('finishes the bank after a cut-off run, instead of correcting it twice', async () => {
      await correct();
      await writeFile(join(dir, 'bank', `${DATE}.json`), JSON.stringify(live));
      expect(await correct({ apply: false })).toMatchObject({
        status: 'refused',
        reason: expect.stringMatching(/already live/),
      });
      expect(await correct()).toMatchObject({ status: 'finished', warnings: [] });
      expect(await banked()).toEqual(db);
      expect(await logs()).toHaveLength(1);
    });

    it('refuses a spare as well', async () => {
      expect((await correct({ spareId: 'sci' })).status).toBe('refused');
      expect(db).toBe(live);
    });
  });

  describe('when a spare went live but its records were lost', () => {
    beforeEach(() => {
      db = {
        ...live,
        rounds: live.rounds.map((r, i) => (i === 1 ? spare('sci', SCIENCE).round : r)),
      };
    });

    it('can still replace it with another spare', async () => {
      const b = spare('scib', SCIENCE);
      await writeFile(join(options.sparesDir, spareFileName(b)), JSON.stringify(b));
      const r = await runKillSwitch({ ...options, apply: true, spareId: 'scib' });
      expect(r).toMatchObject({ status: 'live', warnings: [] });
      expect(db).toMatchObject({ rounds: { 1: b.round } });
      expect(await banked()).toEqual(db);
    });

    it('rebuilds the record from the bank when finishing', async () => {
      expect(await swap()).toMatchObject({ status: 'finished', warnings: [] });
      expect(await readRemovedRounds(options.logDir)).toEqual([live.rounds[1]]);
      expect(await banked()).toEqual(db);
    });
  });

  it('refuses a bank folder with no puzzle days in it', async () => {
    options.bankDir = options.sparesDir;
    expect(await swap()).toMatchObject({
      status: 'refused',
      reason: expect.stringMatching(/no readable days/),
    });
    expect(db).toBe(live);
  });

  it('building and stocking up need the review log', async () => {
    await expect(readRemovedRounds(join(dir, 'nowhere'))).rejects.toThrow(/Pass --log/);
  });
});
