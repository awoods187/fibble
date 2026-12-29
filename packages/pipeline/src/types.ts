import type { z } from 'zod';
import type {
  CandidateSchema,
  HarvestMonthSchema,
  HarvestSourceSchema,
  TraceSchema,
} from './schemas';
import type { RewordedTruthSchema } from './reword/schemas';

/** Types that several pipeline stages share. A stage's own records are in its `schemas.ts`. */

/** Ties a record to its stage, source revision, prompt version and model. */
export type Trace = z.infer<typeof TraceSchema>;

export interface StageContext {
  /** e.g. "example-v1" here, "production-vN" in the private repo. */
  promptVersion: string;
  /** When true, stages must not call paid APIs. */
  dryRun: boolean;
  now: Date;
}

export type HarvestSource = z.infer<typeof HarvestSourceSchema>;
export type HarvestMonth = z.infer<typeof HarvestMonthSchema>;

export interface HarvestInput {
  source: HarvestSource;
  /** DYK archive months to read, like "2024-05". */
  months: HarvestMonth[];
  /** Unusual articles topics to read, like "Sports" (see UNUSUAL_TOPICS). */
  topics?: string[];
  /** Seed for sampling Unusual articles entries. */
  seed?: string;
  /** Stop after this many candidates. */
  limit: number;
}

/** A harvested claim (stage 1). */
export type Candidate = z.infer<typeof CandidateSchema>;

/** A claim in house style that passed the fact check (stage 2). */
export type RewordedTruth = z.infer<typeof RewordedTruthSchema>;
