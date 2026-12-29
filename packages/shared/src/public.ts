import {
  AnswerResultSchema,
  PublicPuzzleSchema,
  type AnswerResult,
  type LieIndex,
  type PublicPuzzle,
  type Puzzle,
  type Round,
} from './schema';
import { roundFingerprint } from './fingerprint';

/** The note on a mistake in the cards this round has now, if one was found (ADR 0021). */
export const ownCorrection = (round: Round): string | undefined =>
  round.corrections?.find((c) => c.fingerprint === roundFingerprint(round))?.note;

/**
 * Strip every answer field from a puzzle. Fields are copied explicitly
 * (an allow-list), so a new answer field added to the schema can never
 * leak by default. The result is parsed with a strict schema as a backstop.
 * `previousDate` is the last day before this one that had a puzzle, if any.
 */
export function toPublicPuzzle(puzzle: Puzzle, previousDate?: string | null): PublicPuzzle {
  return PublicPuzzleSchema.parse({
    ...(puzzle.sample !== undefined ? { sample: puzzle.sample } : {}),
    date: puzzle.date,
    puzzleNumber: puzzle.puzzleNumber,
    ...(previousDate ? { previousDate } : {}),
    rounds: puzzle.rounds.map((round, i) => ({
      round: i + 1,
      category: round.category,
      difficulty: round.difficulty,
      statements: round.statements.map((s) => ({ text: s.text })),
      ...(round.corrections
        ? {
            corrections: round.corrections.map(({ fingerprint, note }) =>
              fingerprint === roundFingerprint(round) ? { fingerprint } : { fingerprint, note },
            ),
          }
        : {}),
    })),
  });
}

/**
 * Grade a choice and reveal the round's answers. `roundNumber` is 1-based. In a round with a known
 * mistake every choice gets the point, and the reveal says what was wrong.
 */
export function buildAnswerResult(
  round: Round,
  roundNumber: number,
  choice: LieIndex,
): AnswerResult {
  const truths = round.statements.flatMap((s, i) =>
    i === round.lieIndex ? [] : [{ index: i, expansion: s.expansion, source: s.source }],
  );
  const correction = ownCorrection(round);
  return AnswerResultSchema.parse({
    round: roundNumber,
    choice,
    correct: correction !== undefined || choice === round.lieIndex,
    ...(correction !== undefined ? { correction } : {}),
    lieIndex: round.lieIndex,
    lieNote: round.lieNote,
    truths,
  });
}
