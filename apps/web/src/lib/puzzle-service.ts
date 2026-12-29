import {
  AnswerRequestSchema,
  buildAnswerResult,
  isDateArchived,
  isDateReleased,
  isValidDateString,
  roundFingerprint,
  ROUNDS_PER_PUZZLE,
  toPublicPuzzle,
  type PublicPuzzle,
  type Puzzle,
} from '@fibble/shared';
import type { ContentSource } from './content';
import { noteServerError } from './server-errors';

/**
 * Server-side puzzle access with date gating. Every route goes through
 * getPlayablePuzzle, so the gate can't be skipped by one endpoint.
 */

export type Lookup = { ok: true; puzzle: Puzzle } | { ok: false; status: 400 | 404; error: string };

export async function getPlayablePuzzle(
  source: ContentSource,
  date: string,
  now: Date,
): Promise<Lookup> {
  if (!isValidDateString(date)) {
    return { ok: false, status: 400, error: 'Date must be a real date as YYYY-MM-DD' };
  }
  // Unreleased and missing dates get the same 404, so the API never reveals
  // whether a future puzzle exists.
  const notFound = { ok: false, status: 404, error: 'No puzzle for this date' } as const;
  if (!isDateReleased(date, now)) return notFound;
  if (!source.allowArchive && isDateArchived(date, now)) return notFound;
  const puzzle = await source.getPuzzle(date);
  return puzzle ? { ok: true, puzzle } : notFound;
}

/** Request bodies are tiny ({ "choice": n }, a report or an event); anything bigger is abuse, not a player. */
export const MAX_BODY_BYTES = 1024;

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Browsers let any site post a form or plain text here, but not JSON. */
export const isJsonRequest = (request: Request) =>
  /^application\/json\b/i.test(request.headers.get('content-type') ?? '');

export const notJson = () => json({ error: 'Content-Type must be application/json' }, 415);

/** Read a small JSON body, refusing anything large before reading it all. */
export async function readSmallJson(
  request: Request,
  badBody: string,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const tooLarge = () => json({ error: `Body must be under ${MAX_BODY_BYTES} bytes` }, 413);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return { ok: false, response: tooLarge() };
  }
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
      return { ok: false, response: tooLarge() };
    }
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: json({ error: badBody }, 400) };
  }
}

/**
 * A puzzle as public data, with the date of the one before it. Only streaks need that date and the
 * browser can do without it (ADR 0019), so a failed lookup never costs players the puzzle.
 */
export async function withPreviousDate(
  source: ContentSource,
  puzzle: Puzzle,
): Promise<PublicPuzzle> {
  let previous: string | null = null;
  try {
    previous = await source.previousDate(puzzle.date);
  } catch (e) {
    console.error(`No previous puzzle date (${e instanceof Error ? e.name : 'unknown error'})`);
    // Players won't notice, but streaks would break after the next gap.
    await noteServerError('previous puzzle date', e);
  }
  return toPublicPuzzle(puzzle, previous);
}

/** GET /api/puzzle/[date] */
export async function handleGetPuzzle(source: ContentSource, date: string, now: Date) {
  const lookup = await getPlayablePuzzle(source, date, now);
  if (!lookup.ok) return json({ error: lookup.error }, lookup.status);
  return json(await withPreviousDate(source, lookup.puzzle));
}

const BAD_ANSWER = 'Body must be JSON: { "choice": 0 | 1 | 2 }';

/** POST /api/puzzle/[date]/round/[n]/answer */
export async function handleAnswer(
  source: ContentSource,
  date: string,
  n: string,
  request: Request,
  now: Date,
) {
  const round = /^[1-9]\d*$/.test(n) ? Number(n) : NaN;
  if (!(round >= 1 && round <= ROUNDS_PER_PUZZLE)) {
    return json({ error: `Round must be 1 to ${ROUNDS_PER_PUZZLE}` }, 400);
  }
  const body = await readSmallJson(request, BAD_ANSWER);
  if (!body.ok) return body.response;
  const parsed = AnswerRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: BAD_ANSWER }, 400);
  }
  const lookup = await getPlayablePuzzle(source, date, now);
  if (!lookup.ok) return json({ error: lookup.error }, lookup.status);
  const target = lookup.puzzle.rounds[round - 1];
  if (!target) return json({ error: 'No such round' }, 404);
  // The kill switch replaced this round while the player had the old cards open (ADR 0015).
  const seen = parsed.data.fingerprint;
  if (seen && seen !== roundFingerprint(target)) {
    return json({ error: 'This round was replaced' }, 409);
  }
  return json(buildAnswerResult(target, round, parsed.data.choice));
}
