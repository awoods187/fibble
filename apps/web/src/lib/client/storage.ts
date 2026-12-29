import {
  emptyStats,
  type GameState,
  GameStateSchema,
  markSent,
  PuzzleDateSchema,
  SentEventsSchema,
  type Stats,
  StatsSchema,
} from '@fibble/shared';

/**
 * Progress and streaks live in localStorage (PRD F8: no account). Everything read back is
 * validated; anything unreadable is ignored rather than crashing the game. Storage can be
 * unavailable (private browsing, blocked), so every call is wrapped.
 */

const GAME_KEY = (date: string) => `fibble:game:${date}`;
const STATS_KEY = 'fibble:stats';
const HOWTO_KEY = 'fibble:seen-howto';
// Not a field of `fibble:stats`: a tab still running older code would reject the new field and
// reset the player's streak.
const FIRST_FINISH_KEY = 'fibble:first-finish';
const SENT_KEY = 'fibble:sent-events';

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the game still works, it just won't resume.
  }
}

export function loadGame(date: string): GameState | undefined {
  const parsed = GameStateSchema.safeParse(read(GAME_KEY(date)));
  return parsed.success && parsed.data.date === date ? parsed.data : undefined;
}

export const saveGame = (state: GameState) => write(GAME_KEY(state.date), state);

/** Fired on `window` when a game is saved after the player left it, for a list showing its score. */
export const GAME_SAVED = 'fibble:game-saved';

export function loadStats(): Stats {
  const parsed = StatsSchema.safeParse(read(STATS_KEY));
  return parsed.success ? parsed.data : emptyStats();
}

export const saveStats = (stats: Stats) => write(STATS_KEY, stats);

export const hasSeenHowTo = () => read(HOWTO_KEY) === true;
export const markHowToSeen = () => write(HOWTO_KEY, true);

/** A first-time visitor: no stats and never saw the how-to. */
export const isFirstVisit = () => !hasSeenHowTo() && loadStats().played === 0;

/** The first day this browser finished, or undefined if none, or if it was before we kept it. */
export function loadFirstFinish(): string | undefined {
  const parsed = PuzzleDateSchema.safeParse(read(FIRST_FINISH_KEY));
  return parsed.success ? parsed.data : undefined;
}

export const saveFirstFinish = (date: string) => write(FIRST_FINISH_KEY, date);

/** Backs up `fibble:sent-events` while the page is open, in case storage is blocked. */
const sentHere = new Set<string>();

/** True the first time an event is claimed for a day, so each is sent once per browser. */
export function claimEvent(date: string, key: string): boolean {
  const saved = SentEventsSchema.safeParse(read(SENT_KEY));
  const next = markSent(saved.success ? saved.data : {}, date, key);
  const id = `${date} ${key}`;
  if (!next || sentHere.has(id)) return false;
  sentHere.add(id);
  write(SENT_KEY, next);
  return true;
}
