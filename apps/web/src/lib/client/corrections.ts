import {
  applyResult,
  type GameState,
  isFinished,
  newCorrection,
  type PublicRound,
  rescoreDay,
  score,
} from '@fibble/shared';
import { fetchPuzzle, submitAnswer } from './api';
import { loadGame, loadStats, saveGame, saveStats } from './storage';

/**
 * Catch a saved game up with mistakes found since it was played (ADR 0021): each corrected round
 * gets its point and its note. A round that can't be checked now is left for the next visit.
 */
export async function withCorrections(state: GameState, rounds: PublicRound[]): Promise<GameState> {
  let next = state;
  for (const [n, round] of rounds.entries()) {
    const play = state.rounds[n];
    const correction = play && newCorrection(play, round);
    if (!correction || !play.result) continue;
    // No note means the cards are still in play. The server sends it with their answer.
    const result =
      correction.note === undefined
        ? await submitAnswer(state.date, n + 1, play.result.choice, play.fingerprint).catch(
            () => undefined,
          )
        : { ...play.result, correct: true, correction: correction.note };
    if (result) next = applyResult(next, n, result);
  }
  return next;
}

/** Save a corrected game, and move its day to the new score if it was already counted. */
export function saveCorrected(before: GameState, after: GameState): void {
  if (after === before) return;
  saveGame(after);
  if (isFinished(before)) saveStats(rescoreDay(loadStats(), score(before), score(after)));
}

export interface EarlierCorrections {
  puzzleNumber: number;
  corrections: { round: number; note: string }[];
}

/**
 * Corrections to the puzzle before today's, for someone who finished it and hasn't been back. Most
 * players open each day once, so without this they would never hear about a mistake. `save` keeps
 * the points; it's separate so a page that's going away can drop them.
 */
export async function findEarlierCorrections(
  date: string,
): Promise<(EarlierCorrections & { save: () => void }) | undefined> {
  const before = loadGame(date);
  if (!before || !isFinished(before)) return undefined;
  const res = await fetchPuzzle(date).catch(() => null);
  if (!res?.ok) return undefined;
  const after = await withCorrections(before, res.puzzle.rounds);
  if (after === before) return undefined;
  return {
    puzzleNumber: after.puzzleNumber,
    corrections: after.rounds.flatMap((r, i) =>
      r.result?.correction !== undefined && r !== before.rounds[i]
        ? [{ round: i + 1, note: r.result.correction }]
        : [],
    ),
    save: () => saveCorrected(before, after),
  };
}
