import { dayChange, type GameState, localDateString } from '@fibble/shared';
import { hasPuzzle } from './api';

/**
 * Notices that a new day has started while the page was left open. The game picks its day once,
 * when it loads, and an installed app can sit in memory for days without loading again.
 *
 * It asks the server first, then decides from what's on screen once the reply is in: the player
 * may have started playing, or left, while it was on its way.
 */

const CHECK_MS = 1000;
/** Wait this long after a failed check: a phone's network is often not back when it wakes. */
const RETRY_MS = 10_000;

interface Options {
  /** The local date the page was loaded for. */
  loadedFor: string;
  /** The game on screen, or undefined if there was no puzzle to show. */
  getGame: () => GameState | undefined;
  /** Say whether today's puzzle is ready, without disturbing what's on screen. */
  setReady: (ready: boolean) => void;
  /** Load the page again, which starts today's puzzle. */
  reload: () => void;
}

/** Start watching. Returns a function that stops. */
export function watchForNewDay({ loadedFor, getGame, setReady, reload }: Options): () => void {
  /** The last date dealt with. */
  let settled = loadedFor;
  let returning = false;
  let busy = false;
  let stopped = false;
  let retryAt = 0;

  // Hidden pages wait for the player: starting a day in the background would start its clock.
  const hidden = () => document.visibilityState !== 'visible';
  const localToday = () => localDateString(new Date());

  async function check() {
    if (busy || hidden() || Date.now() < retryAt) return;
    const today = localToday();
    if (today === settled) {
      if (!returning) return;
      const game = getGame();
      if (game && game.date >= today) {
        returning = false;
        return;
      }
    } else {
      // Whatever was ready before is no longer today's.
      setReady(false);
    }

    busy = true;
    const available = await hasPuzzle(today);
    busy = false;
    // Gone, or past midnight, since asking: the next check starts again.
    if (stopped || hidden() || today !== localToday()) return;
    if (available === undefined) {
      retryAt = Date.now() + RETRY_MS;
      return;
    }

    const game = getGame();
    const step = game
      ? dayChange(game, today, { returning, available })
      : !available
        ? 'stay'
        : returning
          ? 'reload'
          : 'offer';
    settled = today;
    returning = false;
    if (step === 'offer') setReady(true);
    // The page already loaded for today and found no puzzle: loading it again won't help.
    else if (step === 'reload' && (available || today !== loadedFor)) reload();
  }

  function onReturn() {
    if (hidden()) return;
    returning = true;
    retryAt = 0;
    void check();
  }

  const id = window.setInterval(() => void check(), CHECK_MS);
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('pageshow', onReturn);
  return () => {
    stopped = true;
    window.clearInterval(id);
    document.removeEventListener('visibilitychange', onReturn);
    window.removeEventListener('pageshow', onReturn);
  };
}
