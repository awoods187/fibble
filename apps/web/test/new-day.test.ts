import { type GameState, newGame, startRound } from '@fibble/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasPuzzle } from '@/lib/client/api';
import { watchForNewDay } from '@/lib/client/new-day';

vi.mock('@/lib/client/api', () => ({ hasPuzzle: vi.fn() }));
const asked = vi.mocked(hasPuzzle);

const DAY = '2026-12-29';
/** Still on the welcome screen; round 1 on screen; results showing. */
const welcome = newGame(DAY, 1);
const playing = startRound(welcome, 0, 1000);
const finished: GameState = { ...playing, current: 5 };

let page: EventTarget & { visibilityState: string };
let game: GameState | undefined;
/** Every call to setReady, in order. */
let ready: boolean[];
let reload: ReturnType<typeof vi.fn<() => void>>;
let stop: () => void;

const watch = (onScreen: GameState | undefined, loadedFor = DAY) => {
  game = onScreen;
  stop = watchForNewDay({
    loadedFor,
    getGame: () => game,
    setReady: (r) => ready.push(r),
    reload,
  });
};
const show = async (visible: boolean) => {
  page.visibilityState = visible ? 'visible' : 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
};
/** Leave the page, and come back at a local time. */
const comeBackAt = async (time: Date) => {
  await show(false);
  vi.setSystemTime(time);
  await show(true);
};
/** The server takes this long to answer. */
const slowReply = (ms: number) =>
  asked.mockImplementation(() => new Promise((r) => setTimeout(() => r(true), ms)));

const NEXT_MORNING = new Date(2026, 11, 30, 8);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 29, 23, 59, 50));
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const win = Object.assign(new EventTarget(), {
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', win);
  ready = [];
  reload = vi.fn<() => void>();
  asked.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('watchForNewDay', () => {
  it('asks nothing of the server until the day changes', async () => {
    watch(playing);
    await vi.advanceTimersByTimeAsync(5000);
    await show(false);
    await show(true);
    expect(asked).not.toHaveBeenCalled();
  });

  it('offers the new puzzle at midnight to someone looking at the page', async () => {
    watch(finished);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked.mock.calls).toEqual([['2026-12-30']]);
    expect(ready).toEqual([false, true]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads when the player comes back the next day', async () => {
    watch(finished);
    await comeBackAt(NEXT_MORNING);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ready).not.toContain(true);
  });

  it("keeps yesterday's unfinished game, but not an older one", async () => {
    watch(playing);
    await comeBackAt(NEXT_MORNING);
    expect(ready.at(-1)).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    await comeBackAt(new Date(2026, 11, 31, 8));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('moves on once a kept game is finished and the player comes back again', async () => {
    watch(playing);
    await comeBackAt(NEXT_MORNING);
    game = finished;
    await comeBackAt(new Date(2026, 11, 30, 12));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the page is hidden', async () => {
    watch(playing);
    await show(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).not.toHaveBeenCalled();
  });

  it('stays put while offline, then moves on when the network is back', async () => {
    asked.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
    watch(finished);
    await comeBackAt(NEXT_MORNING);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(asked).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stops watching when told to, even with a request on its way', async () => {
    slowReply(500);
    watch(finished);
    await comeBackAt(NEXT_MORNING);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('watchForNewDay: things that change while the server is answering', () => {
  it('keeps a game that was started in the meantime', async () => {
    slowReply(4000);
    watch(welcome);
    await comeBackAt(NEXT_MORNING);
    game = playing;
    await vi.advanceTimersByTimeAsync(4000);
    expect(reload).not.toHaveBeenCalled();
    expect(ready.at(-1)).toBe(true);
  });

  it('never reloads a page the player has left, and handles their next return', async () => {
    slowReply(4000);
    watch(finished);
    await comeBackAt(NEXT_MORNING);
    await show(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reload).not.toHaveBeenCalled();
    await show(true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('asks again if midnight passes', async () => {
    slowReply(4000);
    vi.setSystemTime(new Date(2026, 11, 30, 23, 59, 58));
    watch(finished);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(asked.mock.calls).toEqual([['2026-12-30'], ['2026-12-31']]);
    expect(ready.at(-1)).toBe(true);
  });
});

describe('watchForNewDay: days with no puzzle', () => {
  beforeEach(() => void asked.mockResolvedValue(false));

  it("keeps yesterday's game and results, and never says one is ready", async () => {
    for (const onScreen of [playing, finished]) {
      watch(onScreen);
      await comeBackAt(NEXT_MORNING);
      await vi.advanceTimersByTimeAsync(5000);
      stop();
    }
    expect(asked).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
    expect(ready).not.toContain(true);
  });

  it('leaves a game too old to finish, once', async () => {
    watch(playing);
    await comeBackAt(new Date(2026, 11, 31, 8));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("takes back yesterday's offer", async () => {
    asked.mockResolvedValueOnce(true);
    watch(finished);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ready.at(-1)).toBe(true);
    vi.setSystemTime(new Date(2026, 11, 31, 0, 0, 1));
    await vi.advanceTimersByTimeAsync(2000);
    expect(ready.at(-1)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('takes the offer back at once, even with no connection', async () => {
    asked.mockResolvedValueOnce(true).mockResolvedValue(undefined);
    watch(finished);
    await vi.advanceTimersByTimeAsync(60_000);
    vi.setSystemTime(new Date(2026, 11, 31, 0, 0, 1));
    await vi.advanceTimersByTimeAsync(2000);
    expect(ready.at(-1)).toBe(false);
  });

  it('looks again whenever the player comes back to the empty page', async () => {
    watch(undefined);
    await show(false);
    await show(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    asked.mockResolvedValue(true);
    await show(false);
    await show(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("finds a late puzzle when the page is standing in with yesterday's", async () => {
    // Loaded on the 30th, which had no puzzle yet, so the server's UTC day was shown.
    vi.setSystemTime(NEXT_MORNING);
    watch(finished, '2026-12-30');
    await show(false);
    await show(true);
    expect(reload).not.toHaveBeenCalled();
    asked.mockResolvedValue(true);
    await show(false);
    await show(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads over and over when the page already loaded for an empty day', async () => {
    // In development a sample from weeks ago stands in for today.
    watch(finished, '2027-01-20');
    vi.setSystemTime(new Date(2027, 0, 20, 8));
    for (let i = 0; i < 3; i++) {
      await show(false);
      await show(true);
    }
    expect(reload).not.toHaveBeenCalled();
  });
});
