import { CATEGORIES, type GameEvent, GameEventSchema } from '@fibble/shared';
import type { ContentSource } from './content';
import { getPlayablePuzzle, isJsonRequest, json, notJson, readSmallJson } from './puzzle-service';

export type EventProperties = Record<string, string | number | boolean>;

/** Where counts go: PostHog in production, nowhere elsewhere (see ./events). */
export interface EventSink {
  capture(name: GameEvent['event'], properties: EventProperties): Promise<void>;
}

const BAD_BODY = 'Body must be a JSON game event';

/**
 * POST /api/event. Passes on what the schema allows and nothing about the request: no IP
 * address, user agent or ID. The sink runs through `defer`, after the reply has been sent.
 */
export async function handleEvent(
  source: ContentSource,
  sink: EventSink | undefined,
  request: Request,
  now: Date,
  defer: (work: () => Promise<void>) => void,
) {
  if (!isJsonRequest(request)) return notJson();
  const body = await readSmallJson(request, BAD_BODY);
  if (!body.ok) return body.response;
  const parsed = GameEventSchema.safeParse(body.value);
  if (!parsed.success) return json({ error: BAD_BODY }, 400);
  const accepted = json({ ok: true }, 202);
  if (!sink) return accepted;

  const { event, ...details } = parsed.data;
  const lookup = await getPlayablePuzzle(source, details.date, now);
  if (!lookup.ok) return json({ error: lookup.error }, lookup.status);
  if (lookup.puzzle.sample) return accepted;

  const properties: EventProperties = { ...details, puzzle: lookup.puzzle.puzzleNumber };
  const category = 'round' in details ? CATEGORIES[details.round - 1]?.name : undefined;
  if (category) properties.category = category;
  defer(async () => {
    try {
      await sink.capture(event, properties);
    } catch (e) {
      // Log only the error's class: its text could include the request.
      console.error(`Event not counted: ${e instanceof Error ? e.name : 'unknown error'}`);
    }
  });
  return accepted;
}
