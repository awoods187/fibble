import { ReportRequestSchema, roundFingerprint } from '@fibble/shared';
import type { NewReport } from '@fibble/db';
import type { ContentSource } from './content';
import type { EventSink } from './event-service';
import { captureQuietly } from './events';
import { getPlayablePuzzle, isJsonRequest, json, notJson, readSmallJson } from './puzzle-service';
import { noteServerError } from './server-errors';

/** Where reports go: Postgres in production, the console elsewhere (see ./reports). */
export interface ReportSink {
  add(report: NewReport): Promise<void>;
}

const BAD_BODY = 'Body must be JSON: { "date", "round": 1-5, "card": 0-2, "reason" }';

/**
 * POST /api/report. Stores the reported card with its text, and nothing about the player.
 * It never says whether a reason fits the card, since that would hint at which one is the lie.
 * Stored reports are also counted in `events`, through `defer` once the reply has been sent, so
 * Andy gets an email (ADR 0020).
 */
export async function handleReport(
  source: ContentSource,
  sink: ReportSink,
  events: EventSink | undefined,
  request: Request,
  now: Date,
  defer: (work: () => Promise<void>) => void,
) {
  if (!isJsonRequest(request)) return notJson();
  const body = await readSmallJson(request, BAD_BODY);
  if (!body.ok) return body.response;
  const parsed = ReportRequestSchema.safeParse(body.value);
  if (!parsed.success) return json({ error: BAD_BODY }, 400);

  const { fingerprint, ...report } = parsed.data;
  const lookup = await getPlayablePuzzle(source, report.date, now);
  if (!lookup.ok) return json({ error: lookup.error }, lookup.status);
  const round = lookup.puzzle.rounds[report.round - 1];
  const statement = round?.statements[report.card]?.text;
  if (!round || !statement) return json({ error: 'No such card' }, 404);
  // The reported cards were already replaced (ADR 0015): don't pin the report on the new ones.
  if (fingerprint && fingerprint !== roundFingerprint(round)) return json({ ok: true }, 201);

  try {
    await sink.add({ ...report, statement });
  } catch (e) {
    // Driver errors can echo parts of the connection string: log only the error's class.
    console.error(`Could not store a problem report (${e instanceof Error ? e.name : 'unknown'})`);
    await noteServerError('/api/report', e);
    return json({ error: 'Reports are unavailable right now' }, 503);
  }
  if (events && !lookup.puzzle.sample) {
    const { date, card, reason } = report;
    // Cards count from 1 here, as in the hosting guide's report query.
    const counted = { date, round: report.round, card: card + 1, reason };
    const puzzle = lookup.puzzle.puzzleNumber;
    defer(() => captureQuietly(events, 'problem_reported', { ...counted, puzzle }));
  }
  return json({ ok: true }, 201);
}
