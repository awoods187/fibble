import { after } from 'next/server';
import type { EventSink } from './event-service';
import { captureQuietly, getEventSink } from './events';

/**
 * Counts errors on our server, so an hourly alert can email Andy (ADR 0020). Only the route's name
 * and the error's class are sent: an error's text can hold a connection string, and a request can
 * hold details of the player.
 */

/** Count the same error at most this often, so an outage can't use up PostHog's free month. */
export const QUIET_MS = 60_000;
const lastCounted = new Map<string, number>();

export async function countServerError(
  sink: EventSink,
  route: string,
  error: unknown,
  now: number = Date.now(),
): Promise<void> {
  const kind = error instanceof Error ? error.name : 'unknown';
  const key = `${route} ${kind}`;
  if (now - (lastCounted.get(key) ?? -Infinity) < QUIET_MS) return;
  lastCounted.set(key, now);
  await captureQuietly(sink, 'server_error', { route, kind });
}

/** Count an error once the reply has been sent. Await it, in case there's no reply to wait for. */
export async function noteServerError(route: string, error: unknown): Promise<void> {
  const sink = getEventSink();
  if (!sink) return;
  const count = () => countServerError(sink, route, error);
  try {
    after(count);
  } catch {
    // Next has already left the request behind.
    await count();
  }
}
