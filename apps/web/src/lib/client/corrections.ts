import {
  type AnswerResult,
  applyCorrections,
  type GameState,
  isFinished,
  newCorrection,
  type PublicRound,
  rescoreDay,
  score,
} from '@fibble/shared';
import { CHECK_TIMEOUT_MS, fetchPuzzle, submitAnswer } from './api';
import { loadGame, loadStats, saveGame, saveStats } from './storage';

/**
 * Mistakes found in rounds since the player answered them (ADR 0021): the new result for each, with
 * its point and its note. A round that can't be checked now is left for the next visit. This can
 * take a while, so never keep the player waiting for it.
 */
export async function findCorrections(
  game: GameState,
  rounds: PublicRound[],
): Promise<AnswerResult[]> {
  const found = await Promise.all(
    rounds.map(async (round, n) => {
      const play = game.rounds[n];
      const correction = play && newCorrection(play, round);
      if (!correction || !play.result) return [];
      if (correction.note !== undefined) {
        return [{ ...play.result, correct: true, correction: correction.note }];
      }
      // No note means the cards are still in play. The server sends it with their answer.
      const { choice } = play.result;
      return submitAnswer(game.date, n + 1, choice, play.fingerprint, CHECK_TIMEOUT_MS).then(
        (result) => [result],
        () => [],
      );
    }),
  );
  return found.flat();
}

/**
 * Put corrections in the saved game, and move its day to the new score if it was already counted.
 * An archive game never is.
 * It works on what is saved now, not on a copy read earlier: another tab may have played on, or
 * saved these corrections already.
 */
export function saveCorrections(date: string, results: AnswerResult[]): void {
  const before = loadGame(date);
  if (!before) return;
  const after = applyCorrections(before, results);
  if (after === before) return;
  saveGame(after);
  if (isFinished(before) && !before.archive) {
    saveStats(rescoreDay(loadStats(), score(before), score(after)));
  }
}

export interface EarlierCorrections {
  date: string;
  puzzleNumber: number;
  results: AnswerResult[];
}

/**
 * Corrections to the puzzle before today's, for someone who finished it and hasn't been back. Most
 * players open each day once, so without this they would never hear about a mistake.
 */
export async function findEarlierCorrections(
  date: string,
): Promise<EarlierCorrections | undefined> {
  const game = loadGame(date);
  if (!game || !isFinished(game)) return undefined;
  const res = await fetchPuzzle(date).catch(() => null);
  if (!res?.ok) return undefined;
  const results = await findCorrections(game, res.puzzle.rounds);
  return results.length ? { date, puzzleNumber: game.puzzleNumber, results } : undefined;
}
