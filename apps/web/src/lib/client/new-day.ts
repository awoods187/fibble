import { dayChange, type GameState, localDateString } from '@fibble/shared';
import { fetchPuzzle } from './api';

/**
 * Notices that a new day has started while the page was left open. The game picks its day once,
 * when it loads, and an installed app can sit in memory for days without loading again.
 *
 * It asks the server before doing anything, so a player is never sent to a page that can't load
 * or told a puzzle is ready when there isn't one.
 */

const CHECK_MS = 1000;
/** Wait this long after a failed check: a phone's network is often not back when it wakes. */
const RETRY_MS = 10_000;

interface Options {
  /** The local date the page was loaded for. */
  loadedFor: string;
  /** The game on screen, or undefined if there was no puzzle to show. */
  getGame: () => GameState | undefined;
  /** Today's puzzle is ready, but the player is busy with this page. */
  offer: () => void;
  /** Load the page again, which starts today's puzzle. */
  reload: () => void;
}

/** Start watching. Returns a function that stops. */
export function watchForNewDay({ loadedFor, getGame, offer, reload }: Options): () => void {
  /** The last date dealt with. */
  let settled = loadedFor;
  let returning = false;
  let busy = false;
  let retryAt = 0;

  async function check() {
    // Hidden pages wait for the player: starting a day in the background would start its clock.
    if (busy || document.visibilityState !== 'visible' || Date.now() < retryAt) return;
    const today = localDateString(new Date());
    if (!returning && today === settled) return;

    const game = getGame();
    const step = !game
      ? returning
        ? 'reload'
        : 'offer'
      : today === loadedFor
        ? 'stay'
        : dayChange(game, today, returning);
    if (step !== 'stay') {
      busy = true;
      const res = await fetchPuzzle(today).catch(() => null);
      busy = false;
      if (!res || (!res.ok && res.status !== 404)) {
        retryAt = Date.now() + RETRY_MS;
        return;
      }
      // With no puzzle today, only an old game is worth leaving, for the page that says so.
      if (step === 'reload' && (res.ok || game)) reload();
      else if (step === 'offer' && res.ok) offer();
    }
    settled = today;
    returning = false;
  }

  function onReturn() {
    if (document.visibilityState !== 'visible') return;
    returning = true;
    retryAt = 0;
    void check();
  }

  const id = window.setInterval(() => void check(), CHECK_MS);
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('pageshow', onReturn);
  return () => {
    window.clearInterval(id);
    document.removeEventListener('visibilitychange', onReturn);
    window.removeEventListener('pageshow', onReturn);
  };
}
