import { ReportRequestSchema, roundFingerprint } from '@fibble/shared';
import type { NewReport } from '@fibble/db';
import type { ContentSource } from './content';
import { getPlayablePuzzle, json, readSmallJson } from './puzzle-service';

/** Where reports go: Postgres in production, the console elsewhere (see ./reports). */
export interface ReportSink {
  add(report: NewReport): Promise<void>;
}

const BAD_BODY = 'Body must be JSON: { "date", "round": 1-5, "card": 0-2, "reason" }';

/**
 * POST /api/report. Stores the reported card with its text, and nothing about the player.
 * It never says whether a reason fits the card, since that would hint at which one is the lie.
 */
export async function handleReport(
  source: ContentSource,
  sink: ReportSink,
  request: Request,
  now: Date,
) {
  // Browsers let any site post a form or plain text here, but not JSON.
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return json({ error: 'Content-Type must be application/json' }, 415);
  }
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
    return json({ error: 'Reports are unavailable right now' }, 503);
  }
  return json({ ok: true }, 201);
}
