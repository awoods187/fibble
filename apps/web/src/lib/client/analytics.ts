import {
  daySeconds,
  type GameEvent,
  type GameState,
  isFromShare,
  retentionDay,
  roundSeconds,
  score,
} from '@fibble/shared';
import { submitEvent } from './api';
import { claimEvent, loadFirstFinish } from './storage';

/**
 * The game's anonymous counts (PRD F13, ADR 0016). Each is sent at most once a day per browser
 * and carries no player ID. Counting must never get in the way of playing, so failures are
 * ignored.
 */

/** The browser asks sites not to track: Global Privacy Control, or the older Do Not Track. */
export function optedOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
}

function track(event: GameEvent, key: string = event.event): void {
  if (optedOut() || !claimEvent(event.date, key)) return;
  void submitEvent(event).catch(() => {});
}

export function trackStarted(date: string, newPlayer: boolean): void {
  track({
    event: 'day_started',
    date,
    newPlayer,
    fromShare: isFromShare(window.location.search),
    daysSinceFirst: retentionDay(loadFirstFinish(), date),
  });
}

/** A round (0-4) got its answer. */
export function trackAnswered(state: GameState, n: number): void {
  const result = state.rounds[n]?.result;
  if (!result) return;
  track(
    {
      event: 'round_answered',
      date: state.date,
      round: n + 1,
      correct: result.correct,
      seconds: roundSeconds(state, n),
    },
    `round_answered:${n + 1}`,
  );
}

export function trackFinished(state: GameState): void {
  track({
    event: 'day_finished',
    date: state.date,
    score: score(state),
    seconds: daySeconds(state),
    firstFinish: loadFirstFinish() === state.date,
  });
}

export const trackShared = (date: string) => track({ event: 'result_shared', date });

export const trackSourceOpened = (date: string) => track({ event: 'source_opened', date });

/**
 * The player is looking at our error page (ADR 0020). Errors that came from the server carry a
 * digest; any other is a crash in the browser, which nothing else would tell us about.
 */
export function trackErrorPage(error: Error & { digest?: string }): void {
  if (optedOut()) return;
  const cause = error.digest ? 'server' : 'browser';
  void submitEvent({ event: 'error_page_shown', cause }).catch(() => {});
}
