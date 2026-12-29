import {
  applyResult,
  chooseLie,
  type GameState,
  newGame,
  openedFrom,
  startRound,
} from '@fibble/shared';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const DATE = '2027-01-05';
const on = (date: string) => newGame(date, 8);

function fakeStorage(broken = false) {
  const m = new Map<string, string>();
  const guard = () => {
    if (broken) throw new Error('SecurityError');
  };
  return {
    getItem: (k: string) => (guard(), m.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void m.set(k, v)),
  };
}

/** Round n (0-4) answered in 9 seconds: card 0 picked, and it was the lie unless `wrong`. */
function answer(state: GameState, n: number, wrong = false): GameState {
  const r = chooseLie(startRound(state, n, 1_000), n, 0, 10_000);
  if (!r.ok) throw new Error('locked');
  const source = { title: 'T', url: 'https://en.wikipedia.org/wiki/T', revisionId: 1 };
  const [lieIndex, a, b] = wrong ? ([1, 0, 2] as const) : ([0, 1, 2] as const);
  return applyResult(r.state, n, {
    round: n + 1,
    choice: 0,
    correct: !wrong,
    lieIndex,
    lieNote: '',
    truths: [
      { index: a, expansion: '', source },
      { index: b, expansion: '', source },
    ],
  });
}

describe('client analytics', () => {
  const send = vi.fn<typeof fetch>(async () => new Response('{}', { status: 202 }));
  const sent = () => send.mock.calls.map((c) => JSON.parse(String(c[1]?.body)));

  /** Loads the modules afresh, like reloading the page. */
  const load = async () => {
    vi.resetModules();
    return {
      ...(await import('@/lib/client/analytics')),
      ...(await import('@/lib/client/storage')),
    };
  };
  const visit = (search = '', localStorage = fakeStorage()) =>
    vi.stubGlobal('window', { localStorage, location: { search } });

  beforeEach(() => {
    send.mockClear();
    vi.stubGlobal('fetch', send);
    vi.stubGlobal('navigator', {});
    visit();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('counts a new player who came from a shared result', async () => {
    visit('?utm_source=share');
    (await load()).trackStarted(on(DATE), true);
    expect(sent()).toEqual([
      { event: 'day_started', date: DATE, newPlayer: true, fromShare: true },
    ]);
    expect(send.mock.calls[0]?.[0]).toBe('/api/event');
    expect(send.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', keepalive: true });
  });

  it('says when a returning player first finished exactly 7 days ago', async () => {
    const a = await load();
    a.saveFirstFinish('2026-12-29');
    a.trackStarted(on(DATE), false);
    expect(sent()).toEqual([
      { event: 'day_started', date: DATE, newPlayer: false, fromShare: false, daysSinceFirst: 7 },
    ]);
  });

  it('leaves the day count out on other days, so visits do not stand out', async () => {
    const a = await load();
    a.saveFirstFinish('2026-12-30');
    a.trackStarted(on(DATE), false);
    expect(sent()).toEqual([
      { event: 'day_started', date: DATE, newPlayer: false, fromShare: false },
    ]);
  });

  it("still counts today once after yesterday's tab sends something", async () => {
    (await load()).trackStarted(on('2027-01-06'), false);
    (await load()).trackShared(on(DATE));
    (await load()).trackStarted(on('2027-01-06'), false);
    expect(sent().map((e) => e.event)).toEqual(['day_started', 'result_shared']);
  });

  it('sends each event once a day, even after a reload', async () => {
    const a = await load();
    a.trackShared(on(DATE));
    a.trackShared(on(DATE));
    (await load()).trackShared(on(DATE));
    expect(send).toHaveBeenCalledTimes(1);
    a.trackShared(on('2027-01-06'));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('counts every round once, and the finished day', async () => {
    const a = await load();
    a.saveFirstFinish(DATE);
    let state = newGame(DATE, 8);
    a.trackAnswered(state, 0);
    expect(send).not.toHaveBeenCalled();
    for (let n = 0; n < 5; n++) {
      state = answer(state, n, n === 2);
      a.trackAnswered(state, n);
      a.trackAnswered(state, n);
    }
    a.trackFinished(state);
    expect(sent().map((e) => [e.event, e.round, e.correct, e.seconds])).toEqual([
      ['round_answered', 1, true, 9],
      ['round_answered', 2, true, 9],
      ['round_answered', 3, false, 9],
      ['round_answered', 4, true, 9],
      ['round_answered', 5, true, 9],
      ['day_finished', undefined, undefined, 45],
    ]);
    expect(sent().at(-1)).toEqual({
      event: 'day_finished',
      date: DATE,
      score: 4,
      seconds: 45,
      firstFinish: true,
    });
  });

  it("says a later finish isn't the first, without saying how long it has been", async () => {
    const a = await load();
    a.saveFirstFinish('2027-01-04');
    a.trackFinished(newGame(DATE, 8));
    expect(sent()).toEqual([
      { event: 'day_finished', date: DATE, score: 0, seconds: 0, firstFinish: false },
    ]);
  });

  it('counts an archive game only as started and finished, apart from daily ones', async () => {
    const a = await load();
    let state = openedFrom(on(DATE), 'archive');
    a.trackStarted(state, true);
    for (let n = 0; n < 5; n++) {
      state = answer(state, n, n === 2);
      a.trackAnswered(state, n);
    }
    a.trackFinished(state);
    a.trackFinished(state);
    a.trackShared(state);
    a.trackSourceOpened(state);
    expect(sent()).toEqual([
      { event: 'archive_started', date: DATE, newPlayer: true },
      { event: 'archive_finished', date: DATE, score: 4 },
    ]);
  });

  it.each([{ globalPrivacyControl: true }, { doNotTrack: '1' }])(
    'sends nothing when the browser asks not to be tracked (%j)',
    async (nav) => {
      vi.stubGlobal('navigator', nav);
      const a = await load();
      a.trackStarted(on(DATE), true);
      a.trackSourceOpened(on(DATE));
      a.trackErrorPage(new Error('x'));
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each([
    [Object.assign(new Error('x'), { digest: '123' }), 'server'],
    [new TypeError('secret-host refused'), 'browser'],
  ])('counts the error page, saying only where it broke (%#)', async (error, cause) => {
    (await load()).trackErrorPage(error);
    expect(sent()).toEqual([{ event: 'error_page_shown', cause }]);
  });

  it('never breaks the game when storage is blocked or the network is down', async () => {
    visit('', fakeStorage(true));
    send.mockRejectedValueOnce(new TypeError('offline'));
    const a = await load();
    expect(() => a.trackSourceOpened(on(DATE))).not.toThrow();
    a.trackSourceOpened(on(DATE));
    expect(send).toHaveBeenCalledTimes(1);
    send.mockRejectedValueOnce(new TypeError('offline'));
    expect(() => a.trackErrorPage(new Error('x'))).not.toThrow();
  });
});
