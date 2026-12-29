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

/** Where Vercel says how to stay awake. Next documents the first (its `after` page) and uses it. */
const REQUEST_CONTEXTS = ['@next/request-context', '@vercel/request-context'].map(Symbol.for);
type RequestContext = { get(): { waitUntil?(work: Promise<unknown>): void } | undefined };

/**
 * Ask Vercel to keep this server awake until `work` is done, without the reply waiting for it.
 * Next's `after` would be simpler, but it throws in `onRequestError`: Next has left the request by
 * then. Elsewhere nothing is needed, because the server doesn't stop between requests.
 */
function keepAwakeFor(work: Promise<unknown>): void {
  const known = globalThis as { [key: symbol]: RequestContext | undefined };
  for (const key of REQUEST_CONTEXTS) {
    const context = known[key]?.get();
    if (context?.waitUntil) return context.waitUntil(work);
  }
}

/** Count an error in the background. Nothing waits for it: a player may be waiting for the reply. */
export function noteServerError(route: string, error: unknown): void {
  const sink = getEventSink();
  if (sink) keepAwakeFor(countServerError(sink, route, error));
}
