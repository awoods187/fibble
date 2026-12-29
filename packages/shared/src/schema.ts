import { z } from 'zod';
import { CATEGORIES, CATEGORY_NAMES, ROUNDS_PER_PUZZLE, STATEMENTS_PER_ROUND } from './categories';
import { isValidDateString } from './dates';

/**
 * The Zod schemas in this file are the source of truth for puzzle data.
 * Types are inferred from them; never hand-write a parallel interface.
 */

export const STATEMENT_MIN_LENGTH = 80;
export const STATEMENT_MAX_LENGTH = 160;
export const EXPANSION_MAX_LENGTH = 300;

/** A calendar date as YYYY-MM-DD. */
export const PuzzleDateSchema = z
  .string()
  .refine(isValidDateString, { message: 'Expected a real calendar date as YYYY-MM-DD' });

export const SourceSchema = z.strictObject({
  /** Wikipedia article title, shown as "Source: Wikipedia, <title>". */
  title: z.string().min(1),
  url: z.url({ protocol: /^https$/ }),
  /** The article revision the fact was checked against. */
  revisionId: z.int().positive(),
});

/** Exactly one sentence: no sentence break followed by more text. */
const oneSentence = z
  .string()
  .trim()
  .min(1)
  .max(EXPANSION_MAX_LENGTH)
  .refine((s) => !/[.!?]\s+[A-Z]/.test(s), { message: 'Expansion must be a single sentence' });

/**
 * One card. Truths carry `expansion` and `source`; the lie carries neither
 * (its explanation is the round's `lieNote`). That rule is enforced on Round,
 * which is the only place that knows which statement is the lie.
 */
export const StatementSchema = z.strictObject({
  text: z.string().trim().min(STATEMENT_MIN_LENGTH).max(STATEMENT_MAX_LENGTH),
  expansion: oneSentence.optional(),
  source: SourceSchema.optional(),
});

export const LieIndexSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

/** `roundFingerprint` of the cards the player saw, so a replaced round is noticed (ADR 0015). */
export const FingerprintSchema = z.string().regex(/^[0-9a-f]{8}$/);

/**
 * A mistake found after a round went live (ADR 0021). Everyone who answered the cards with this
 * fingerprint gets the point and can read the note. They're either the round's own cards, or ones
 * the kill switch has replaced.
 */
export const CorrectionSchema = z.strictObject({
  fingerprint: FingerprintSchema,
  note: z.string().trim().min(1).max(EXPANSION_MAX_LENGTH),
});

export const RoundSchema = z
  .strictObject({
    category: z.enum(CATEGORY_NAMES),
    difficulty: z.int().min(1).max(5),
    statements: z.array(StatementSchema).length(STATEMENTS_PER_ROUND),
    lieIndex: LieIndexSchema,
    /** The "why it sounded true" line shown on the FIB card. */
    lieNote: z.string().trim().min(1).max(EXPANSION_MAX_LENGTH),
    corrections: z.array(CorrectionSchema).min(1).optional(),
  })
  .superRefine((round, ctx) => {
    round.statements.forEach((statement, i) => {
      const isLie = i === round.lieIndex;
      if (isLie) {
        if (statement.source !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['statements', i, 'source'],
            message: 'The lie must not have a source',
          });
        }
        if (statement.expansion !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['statements', i, 'expansion'],
            message: 'The lie must not have an expansion; use lieNote',
          });
        }
      } else {
        if (statement.source === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['statements', i, 'source'],
            message: 'Every truth must have a source',
          });
        }
        if (statement.expansion === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['statements', i, 'expansion'],
            message: 'Every truth must have an expansion',
          });
        }
      }
    });
  });

export const PuzzleSchema = z
  .strictObject({
    /** Present and true only on the public example content. */
    sample: z.boolean().optional(),
    date: PuzzleDateSchema,
    puzzleNumber: z.int().positive(),
    rounds: z.array(RoundSchema).length(ROUNDS_PER_PUZZLE),
  })
  .superRefine((puzzle, ctx) => {
    puzzle.rounds.forEach((round, i) => {
      const expected = CATEGORIES[i]?.name;
      if (round.category !== expected) {
        ctx.addIssue({
          code: 'custom',
          path: ['rounds', i, 'category'],
          message: `Round ${i + 1} must be "${expected}", got "${round.category}"`,
        });
      }
    });
  });

/* ---------- What the client is allowed to see ---------- */

export const PublicStatementSchema = z.strictObject({
  text: StatementSchema.shape.text,
});

/** The note is left out while its cards can still be answered, because it can give the lie away. */
export const PublicCorrectionSchema = CorrectionSchema.partial({ note: true });

export const PublicRoundSchema = z.strictObject({
  /** 1-based round number, used in the answer URL. */
  round: z.int().min(1).max(ROUNDS_PER_PUZZLE),
  category: z.enum(CATEGORY_NAMES),
  difficulty: z.int().min(1).max(5),
  statements: z.array(PublicStatementSchema).length(STATEMENTS_PER_ROUND),
  corrections: z.array(PublicCorrectionSchema).min(1).optional(),
});

/** The puzzle as served by GET /api/puzzle/[date]: no answers, notes or sources. */
export const PublicPuzzleSchema = z.strictObject({
  sample: z.boolean().optional(),
  date: PuzzleDateSchema,
  puzzleNumber: z.int().positive(),
  /** The last day before this one that had a puzzle, so a gap doesn't break streaks (ADR 0019). */
  previousDate: PuzzleDateSchema.optional(),
  rounds: z.array(PublicRoundSchema).length(ROUNDS_PER_PUZZLE),
});

/* ---------- Answer endpoint ---------- */

export const AnswerRequestSchema = z.strictObject({
  choice: LieIndexSchema,
  fingerprint: FingerprintSchema.optional(),
});

export const RevealedTruthSchema = z.strictObject({
  index: LieIndexSchema,
  expansion: z.string(),
  source: SourceSchema,
});

/** Returned by POST /api/puzzle/[date]/round/[n]/answer once a choice is made. */
export const AnswerResultSchema = z.strictObject({
  round: z.int().min(1).max(ROUNDS_PER_PUZZLE),
  choice: LieIndexSchema,
  /** Whether the player gets the point: they found the lie, or the round was faulty. */
  correct: z.boolean(),
  /** What was wrong with the round, if it was faulty (ADR 0021). */
  correction: z.string().optional(),
  lieIndex: LieIndexSchema,
  lieNote: z.string(),
  truths: z.array(RevealedTruthSchema).length(STATEMENTS_PER_ROUND - 1),
});

/* ---------- Problem reports ---------- */

export const ReportReasonSchema = z.enum(['truth-wrong', 'lie-true', 'offensive']);

/** POST /api/report. Fixed reasons only: no free text, and nothing about the player. */
export const ReportRequestSchema = z.strictObject({
  date: PuzzleDateSchema,
  /** 1-based round number. */
  round: z.int().min(1).max(ROUNDS_PER_PUZZLE),
  /** The reported card's index in the round. */
  card: LieIndexSchema,
  reason: ReportReasonSchema,
  fingerprint: FingerprintSchema.optional(),
});

/* ---------- Analytics ---------- */

/** Longest time an event reports: past an hour, the tab was just left open. */
export const MAX_EVENT_SECONDS = 3600;
const EventSecondsSchema = z.int().min(0).max(MAX_EVENT_SECONDS);
/** The return visits the PRD measures, in days after a player's first finished day. */
export const RETENTION_DAYS = [1, 7, 30] as const;
export type RetentionDay = (typeof RETENTION_DAYS)[number];

/**
 * POST /api/event: what the game counts (PRD F13, ADR 0016). Strict, so nothing about the
 * player, such as an ID, can be added by accident.
 */
export const GameEventSchema = z.discriminatedUnion('event', [
  z.strictObject({
    event: z.literal('day_started'),
    date: PuzzleDateSchema,
    /** This browser's first visit. */
    newPlayer: z.boolean(),
    /** Opened from a link in someone's shared result. */
    fromShare: z.boolean(),
    /**
     * Sent only on the days retention needs. The exact number every day would point back to one
     * first day, and so to one player while there are few.
     */
    daysSinceFirst: z.literal(RETENTION_DAYS).optional(),
  }),
  z.strictObject({
    event: z.literal('round_answered'),
    date: PuzzleDateSchema,
    /** 1-based round number. */
    round: z.int().min(1).max(ROUNDS_PER_PUZZLE),
    correct: z.boolean(),
    seconds: EventSecondsSchema.optional(),
  }),
  z.strictObject({
    event: z.literal('day_finished'),
    date: PuzzleDateSchema,
    score: z.int().min(0).max(ROUNDS_PER_PUZZLE),
    seconds: EventSecondsSchema,
    /** This browser's first finished day. */
    firstFinish: z.boolean(),
  }),
  z.strictObject({ event: z.literal('result_shared'), date: PuzzleDateSchema }),
  z.strictObject({ event: z.literal('source_opened'), date: PuzzleDateSchema }),
  // Archive games have their own events, so the ones above stay about each day's own players.
  z.strictObject({
    event: z.literal('archive_started'),
    date: PuzzleDateSchema,
    /** This browser's first visit. */
    newPlayer: z.boolean(),
  }),
  z.strictObject({
    event: z.literal('archive_finished'),
    date: PuzzleDateSchema,
    score: z.int().min(0).max(ROUNDS_PER_PUZZLE),
  }),
]);

/** GET /api/corrections: the open days on which a mistake was found (ADR 0021). */
export const CorrectedDatesSchema = z.strictObject({ dates: z.array(PuzzleDateSchema) });

/**
 * A player saw our error page (ADR 0020). It has no date, because the puzzle may be what failed.
 * `cause` says whether our server failed or the page crashed in the browser.
 */
export const ErrorPageEventSchema = z.strictObject({
  event: z.literal('error_page_shown'),
  cause: z.enum(['server', 'browser']),
});

export type GameEvent = z.infer<typeof GameEventSchema>;
export type ErrorPageEvent = z.infer<typeof ErrorPageEventSchema>;
export type PuzzleDate = z.infer<typeof PuzzleDateSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Statement = z.infer<typeof StatementSchema>;
export type LieIndex = z.infer<typeof LieIndexSchema>;
export type Correction = z.infer<typeof CorrectionSchema>;
export type Round = z.infer<typeof RoundSchema>;
export type Puzzle = z.infer<typeof PuzzleSchema>;
export type PublicStatement = z.infer<typeof PublicStatementSchema>;
export type PublicCorrection = z.infer<typeof PublicCorrectionSchema>;
export type PublicRound = z.infer<typeof PublicRoundSchema>;
export type PublicPuzzle = z.infer<typeof PublicPuzzleSchema>;
export type AnswerRequest = z.infer<typeof AnswerRequestSchema>;
export type RevealedTruth = z.infer<typeof RevealedTruthSchema>;
export type AnswerResult = z.infer<typeof AnswerResultSchema>;
export type ReportReason = z.infer<typeof ReportReasonSchema>;
export type ReportRequest = z.infer<typeof ReportRequestSchema>;
