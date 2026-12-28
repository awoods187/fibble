import { readSecret } from '@fibble/db';
import type { EventSink } from './event-service';

/** PostHog's US cloud. Set `POSTHOG_HOST` to https://eu.i.posthog.com for an EU project. */
export const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

/** PostHog refused an event. Named for its status, since only error names are logged. */
class PostHogError extends Error {
  constructor(status: number) {
    super(`PostHog replied ${status}`);
    this.name = `PostHogError${status}`;
  }
}

/**
 * Sends counts to PostHog's capture API from our server, so the player's browser never contacts
 * PostHog. Every event gets its own random ID, no person profile and no location lookup: PostHog
 * can count events, but can't tell which came from the same player (ADR 0016).
 */
export function postHogSink(
  key: string,
  host: string = DEFAULT_POSTHOG_HOST,
  send: typeof fetch = fetch,
): EventSink {
  return {
    async capture(name, properties) {
      const res = await send(new URL('/i/v0/e/', host), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          api_key: key,
          event: name,
          distinct_id: crypto.randomUUID(),
          properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new PostHogError(res.status);
    },
  };
}

let sink: EventSink | undefined;

/** PostHog when `POSTHOG_KEY` is set (production); otherwise events are checked and dropped. */
export function chooseEventSink(
  env: Record<string, string | undefined> = process.env,
): EventSink | undefined {
  if (!env.POSTHOG_KEY) return undefined;
  return postHogSink(readSecret('POSTHOG_KEY', env), env.POSTHOG_HOST || undefined);
}

export function getEventSink(): EventSink | undefined {
  sink ??= chooseEventSink();
  return sink;
}
