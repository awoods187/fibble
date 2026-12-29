import { type GameState, markTruth, newGame } from '@fibble/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPuzzle } from '@/lib/client/api';
import { watchForNewDay } from '@/lib/client/new-day';

vi.mock('@/lib/client/api', () => ({ fetchPuzzle: vi.fn() }));
const fetched = vi.mocked(fetchPuzzle);
type Reply = Awaited<ReturnType<typeof fetchPuzzle>>;
const FOUND = { ok: true, puzzle: {} } as Reply;
const NONE: Reply = { ok: false, status: 404 };

const DAY = '2026-12-29';
const untouched = newGame(DAY, 1);
const marked = markTruth(untouched, 0, 1);
if (!marked.ok) throw new Error('expected a marked card');
const midGame = marked.state;

let page: EventTarget & { visibilityState: string };
let offer: ReturnType<typeof vi.fn<() => void>>;
let reload: ReturnType<typeof vi.fn<() => void>>;
let stop: () => void;

const watch = (game: GameState | undefined) => {
  stop = watchForNewDay({ loadedFor: DAY, getGame: () => game, offer, reload });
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
  offer = vi.fn<() => void>();
  reload = vi.fn<() => void>();
  fetched.mockReset().mockResolvedValue(FOUND);
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('watchForNewDay', () => {
  it('asks nothing of the server until the day changes', async () => {
    watch(untouched);
    await vi.advanceTimersByTimeAsync(5000);
    await show(false);
    await show(true);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('offers the new puzzle once at midnight to someone looking at the page', async () => {
    watch(untouched);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetched.mock.calls).toEqual([['2026-12-30']]);
    expect(offer).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads when the player comes back the next day', async () => {
    watch(untouched);
    await comeBackAt(new Date(2026, 11, 30, 8));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(offer).not.toHaveBeenCalled();
  });

  it("keeps yesterday's half-finished game, but not an older one", async () => {
    watch(midGame);
    await comeBackAt(new Date(2026, 11, 30, 8));
    expect(offer).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    await comeBackAt(new Date(2026, 11, 31, 8));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the page is hidden', async () => {
    watch(untouched);
    await show(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('never offers a puzzle that is not there', async () => {
    fetched.mockResolvedValue(NONE);
    watch(untouched);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(offer).not.toHaveBeenCalled();
  });

  it('stays put while offline, then moves on when the network is back', async () => {
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetched.mockResolvedValueOnce({ ok: false, status: 500 });
    watch(untouched);
    await comeBackAt(new Date(2026, 11, 30, 8));
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('on a day with no puzzle, looks again whenever the player comes back', async () => {
    fetched.mockResolvedValue(NONE);
    watch(undefined);
    await show(false);
    await show(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    fetched.mockResolvedValue(FOUND);
    await show(false);
    await show(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('stops watching when told to', async () => {
    watch(untouched);
    stop();
    await comeBackAt(new Date(2026, 11, 30, 8));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetched).not.toHaveBeenCalled();
  });
});
