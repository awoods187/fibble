import {
  type AnswerResult,
  emptyStats,
  type GameState,
  newGame,
  type PublicRound,
  recordCompletion,
  roundFingerprint,
} from '@fibble/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPuzzle, hasPuzzle, PuzzleClosedError, submitAnswer } from '@/lib/client/api';
import { findCorrections, findEarlierCorrections, saveCorrections } from '@/lib/client/corrections';
import {
  isFirstVisit,
  loadGame,
  loadStats,
  markHowToSeen,
  saveGame,
  saveStats,
} from '@/lib/client/storage';

/** A Map-backed localStorage; `broken` makes every call throw, like blocked storage. */
function fakeStorage(broken = false) {
  const m = new Map<string, string>();
  const guard = () => {
    if (broken) throw new Error('SecurityError');
  };
  return {
    map: m,
    getItem: (k: string) => (guard(), m.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void m.set(k, v)),
  };
}

describe('client storage', () => {
  let store: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    store = fakeStorage();
    vi.stubGlobal('window', { localStorage: store });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('saves and resumes a game for its date only', () => {
    const g = newGame('2026-11-25', 1);
    saveGame(g);
    expect(loadGame('2026-11-25')).toEqual(g);
    expect(loadGame('2026-11-26')).toBeUndefined();
  });

  it('ignores saved data that is corrupt or the wrong shape', () => {
    store.map.set('fibble:game:2026-11-25', '{not json');
    store.map.set('fibble:stats', JSON.stringify({ played: 'lots' }));
    expect(loadGame('2026-11-25')).toBeUndefined();
    expect(loadStats()).toEqual(emptyStats());
  });

  it('keeps stats and knows a first visit', () => {
    expect(isFirstVisit()).toBe(true);
    markHowToSeen();
    expect(isFirstVisit()).toBe(false);
    const s = recordCompletion(emptyStats(), '2026-11-25', 4);
    saveStats(s);
    expect(loadStats()).toEqual(s);
  });

  it('still works when storage is blocked', () => {
    vi.stubGlobal('window', { localStorage: fakeStorage(true) });
    expect(() => saveGame(newGame('2026-11-25', 1))).not.toThrow();
    expect(loadGame('2026-11-25')).toBeUndefined();
    expect(loadStats()).toEqual(emptyStats());
  });
});

describe('client api', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reports a missing day by status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    expect(await fetchPuzzle('2026-11-25')).toEqual({ ok: false, status: 404 });
  });

  it('tells from the status alone whether a day has a puzzle', async () => {
    const reply = (r: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(r));
    // A page open since before an update must not trip over a field it doesn't know.
    reply(async () => Response.json({ aNewerFormat: true }));
    expect(await hasPuzzle('2026-11-25')).toBe(true);
    reply(async () => new Response('{}', { status: 404 }));
    expect(await hasPuzzle('2026-11-25')).toBe(false);
    reply(async () => new Response('{}', { status: 500 }));
    expect(await hasPuzzle('2026-11-25')).toBeUndefined();
    reply(async () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await hasPuzzle('2026-11-25')).toBeUndefined();
  });

  it('rejects a puzzle reply that carries answers (strict schema)', async () => {
    const leaky = { date: '2026-11-25', puzzleNumber: 1, rounds: [], lieIndex: 0 };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(leaky)),
    );
    await expect(fetchPuzzle('2026-11-25')).rejects.toThrow();
  });

  it('posts only the choice to the round URL', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', f);
    await expect(submitAnswer('2026-11-25', 2, 1)).rejects.toThrow(/HTTP 500/);
    expect(f).toHaveBeenCalledWith(
      '/api/puzzle/2026-11-25/round/2/answer',
      expect.objectContaining({ method: 'POST', body: '{"choice":1}' }),
    );
  });
});

describe('haptics', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('vibrates the named pattern unless turned off', async () => {
    const { buzz, setHapticsOn } = await import('@/lib/client/haptics');
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    vi.stubGlobal('window', { localStorage: fakeStorage() });
    buzz('wrong');
    expect(vibrate).toHaveBeenLastCalledWith([15, 60, 15]);
    setHapticsOn(false);
    buzz('commit');
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('does nothing where vibration is missing (iOS Safari)', async () => {
    const { buzz } = await import('@/lib/client/haptics');
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('window', { localStorage: fakeStorage() });
    expect(() => buzz('perfect')).not.toThrow();
  });
});

describe('corrections (ADR 0021)', () => {
  const DATE = '2026-11-25';
  const note = 'Card 2 was true after all.';
  const rounds: PublicRound[] = [1, 2, 3, 4, 5].map((round) => ({
    round,
    category: 'History',
    difficulty: 2,
    statements: [0, 1, 2].map((i) => ({ text: `Round ${round}, card ${i} `.padEnd(90, 'x') })),
  }));
  const fingerprint = roundFingerprint(rounds[0]!);
  const answer = (round: number, correct: boolean): AnswerResult => ({
    round,
    choice: 0,
    correct,
    lieIndex: correct ? 0 : 1,
    lieNote: 'Plausible.',
    truths: ([0, 1, 2] as const)
      .filter((i) => i !== (correct ? 0 : 1))
      .map((index) => ({
        index,
        expansion: 'More.',
        source: { title: 'A', url: 'https://en.wikipedia.org/wiki/A', revisionId: 1 },
      })),
  });
  /** A finished day with only round 1 wrong. */
  const finished: GameState = {
    ...newGame(DATE, 2),
    current: 5,
    rounds: rounds.map((r, i) => ({
      truths: [],
      order: [0, 1, 2],
      choice: 0,
      fingerprint: roundFingerprint(r),
      result: answer(i + 1, i > 0),
    })),
  };
  const corrected = (correction: { fingerprint: string; note?: string }) =>
    rounds.map((r, i) => (i === 0 ? { ...r, corrections: [correction] } : r));
  const reply = (fn: () => Promise<Response>) => {
    const mock = vi.fn(fn);
    vi.stubGlobal('fetch', mock);
    return mock;
  };
  const offline = async () => {
    throw new TypeError('offline');
  };

  beforeEach(() => vi.stubGlobal('window', { localStorage: fakeStorage() }));
  afterEach(() => vi.unstubAllGlobals());

  it('asks nothing of the server when nothing was corrected', async () => {
    const asked = reply(offline);
    expect(await findCorrections(finished, rounds)).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
  });

  it('waits for the next visit if a note cannot be fetched, without losing the others', async () => {
    const second = { fingerprint: roundFingerprint(rounds[1]!), note };
    const both = corrected({ fingerprint }).map((r, i) =>
      i === 1 ? { ...r, corrections: [second] } : r,
    );
    reply(offline);
    expect(await findCorrections(finished, both)).toMatchObject([{ round: 2, correction: note }]);
    const asked = reply(async () =>
      Response.json({ ...answer(1, true), lieIndex: 1, correction: note }),
    );
    expect(await findCorrections(finished, both)).toMatchObject([
      { round: 1, correct: true, correction: note },
      { round: 2 },
    ]);
    // It gives up in the end: a phone that just woke can leave a request hanging.
    expect(asked).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('tells a closed puzzle from a failed check', async () => {
    reply(async () => new Response('{}', { status: 404 }));
    await expect(submitAnswer(DATE, 1, 0)).rejects.toThrow(PuzzleClosedError);
    reply(async () => new Response('{}', { status: 500 }));
    await expect(submitAnswer(DATE, 1, 0)).rejects.not.toThrow(PuzzleClosedError);
  });

  it('fixes the saved game and its score, once, whichever tab gets there first', async () => {
    saveGame(finished);
    saveStats({ ...recordCompletion(emptyStats(), DATE, 4), histogram: [0, 0, 0, 0, 2, 0] });
    const results = await findCorrections(finished, corrected({ fingerprint, note }));
    for (let tab = 1; tab <= 2; tab++) {
      saveCorrections(DATE, results);
      expect(loadGame(DATE)?.rounds[0]!.result).toMatchObject({ correct: true, correction: note });
      expect(loadStats()).toMatchObject({ perfectDays: 1, histogram: [0, 0, 0, 0, 1, 1] });
    }
  });

  it('leaves the score history alone until the day is finished, and does nothing unsaved', async () => {
    const results = await findCorrections(finished, corrected({ fingerprint, note }));
    saveCorrections(DATE, results);
    expect(loadGame(DATE)).toBeUndefined();
    const fresh = newGame(DATE, 2).rounds.slice(1);
    saveGame({ ...finished, rounds: [finished.rounds[0]!, ...fresh] });
    saveCorrections(DATE, results);
    expect(loadGame(DATE)?.rounds[0]!.result?.correction).toBe(note);
    expect(loadStats()).toEqual(emptyStats());
  });

  it('fixes an archive game without touching the score history, which it was never in', async () => {
    const history = recordCompletion(emptyStats(), '2026-11-24', 4);
    saveStats(history);
    saveGame({ ...finished, archive: true });
    saveCorrections(DATE, await findCorrections(finished, corrected({ fingerprint, note })));
    expect(loadGame(DATE)?.rounds[0]!.result?.correction).toBe(note);
    expect(loadStats()).toEqual(history);
  });

  it('looks at every corrected day the player finished, except the one on screen', async () => {
    const other = '2026-11-22';
    // The five rounds share a category here, which the public schema allows.
    const day = (date: string) =>
      Response.json({ date, puzzleNumber: 2, rounds: corrected({ fingerprint, note }) });
    const paths: string[] = [];
    const serve = (dates: string[]) =>
      vi.stubGlobal('fetch', async (path: string) => {
        paths.push(path);
        return path === '/api/corrections'
          ? Response.json({ dates })
          : day(path.slice('/api/puzzle/'.length));
      });
    serve([other, DATE, '2026-11-26']);
    saveGame(finished);
    saveGame({ ...finished, date: other });
    saveGame(newGame('2026-11-26', 3));
    const results = [{ round: 1, correction: note }];
    expect(await findEarlierCorrections('2026-11-27')).toMatchObject([
      { date: other, puzzleNumber: 2, results },
      { date: DATE, puzzleNumber: 2, results },
    ]);
    expect(await findEarlierCorrections(DATE)).toMatchObject([{ date: other }]);
    // Asks about nothing else, and nothing at all once they are saved or none were corrected.
    expect(paths).not.toContain('/api/puzzle/2026-11-26');
    for (const { date, results: r } of await findEarlierCorrections(undefined)) {
      saveCorrections(date, r);
    }
    expect(await findEarlierCorrections(undefined)).toEqual([]);
    paths.length = 0;
    serve([]);
    expect(await findEarlierCorrections(undefined)).toEqual([]);
    expect(paths).toEqual(['/api/corrections']);
  });

  it('finds nothing, without failing, when the server cannot say', async () => {
    saveGame(finished);
    reply(offline);
    expect(await findEarlierCorrections(undefined)).toEqual([]);
    reply(async () => new Response('{}', { status: 500 }));
    expect(await findEarlierCorrections(undefined)).toEqual([]);
  });
});
