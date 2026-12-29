import {
  type AnswerResult,
  AnswerResultSchema,
  CorrectedDatesSchema,
  type ErrorPageEvent,
  type GameEvent,
  type LieIndex,
  type PublicPuzzle,
  PublicPuzzleSchema,
  type ReportRequest,
} from '@fibble/shared';

/**
 * The browser's calls to the game API. Every response is validated with the shared schema,
 * so a malformed or unexpected reply fails loudly instead of rendering nonsense.
 */

export type PuzzleFetch = { ok: true; puzzle: PublicPuzzle } | { ok: false; status: number };

export async function fetchPuzzle(date: string): Promise<PuzzleFetch> {
  const res = await fetch(`/api/puzzle/${date}`, { cache: 'no-store' });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, puzzle: PublicPuzzleSchema.parse(await res.json()) };
}

/** Give up on a check after this long: a phone that just woke can leave a request hanging. */
export const CHECK_TIMEOUT_MS = 10_000;

/**
 * Whether a date has a puzzle, or undefined if the server didn't say. Only the status counts: a
 * page left open since before an update may not understand the puzzle itself.
 */
export async function hasPuzzle(date: string): Promise<boolean | undefined> {
  try {
    const res = await fetch(`/api/puzzle/${date}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    return res.ok ? true : res.status === 404 ? false : undefined;
  } catch {
    return undefined;
  }
}

/** The open days on which a mistake was found (ADR 0021). Throws if the server didn't say. */
export async function fetchCorrectedDates(): Promise<string[]> {
  const res = await fetch('/api/corrections', {
    cache: 'no-store',
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Couldn't look for corrections (HTTP ${res.status})`);
  return CorrectedDatesSchema.parse(await res.json()).dates;
}

/** The puzzle can't be played any more: it closed while it was open here (ADR 0022). */
export class PuzzleClosedError extends Error {}

/** The round was replaced since this page loaded it (ADR 0015): fetch the puzzle again. */
export class RoundReplacedError extends Error {}

/** Send the chosen lie for a round (1-based) and get the reveal. `timeout` is in milliseconds. */
export async function submitAnswer(
  date: string,
  round: number,
  choice: LieIndex,
  fingerprint?: string,
  timeout?: number,
): Promise<AnswerResult> {
  const res = await fetch(`/api/puzzle/${date}/round/${round}/answer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ choice, fingerprint }),
    ...(timeout === undefined ? {} : { signal: AbortSignal.timeout(timeout) }),
  });
  if (res.status === 409) throw new RoundReplacedError('This round was replaced');
  if (res.status === 404) throw new PuzzleClosedError('This puzzle has closed');
  if (!res.ok) throw new Error(`The answer couldn't be checked (HTTP ${res.status})`);
  return AnswerResultSchema.parse(await res.json());
}

/** Report a problem with a revealed card. Throws if it wasn't stored. */
export async function submitReport(report: ReportRequest): Promise<void> {
  const res = await fetch('/api/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(report),
  });
  if (!res.ok) throw new Error(`The report couldn't be sent (HTTP ${res.status})`);
}

/** Send one anonymous count. `keepalive` lets it finish if the player leaves the page. */
export async function submitEvent(event: GameEvent | ErrorPageEvent): Promise<void> {
  await fetch('/api/event', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
    keepalive: true,
  });
}
