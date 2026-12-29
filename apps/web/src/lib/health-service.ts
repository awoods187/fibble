import { json } from './puzzle-service';

/**
 * GET /api/health, for a service outside Vercel that checks the site every few minutes
 * (ADR 0020). It says whether the database answers, and nothing about puzzles: a day without one
 * isn't an outage.
 */
export async function handleHealth(checkDatabase: () => Promise<unknown>) {
  try {
    await checkDatabase();
    return json({ ok: true });
  } catch (e) {
    // Driver errors can echo parts of the connection string: log only the error's class.
    console.error(`Health check failed (${e instanceof Error ? e.name : 'unknown'})`);
    return json({ ok: false }, 503);
  }
}

/** The hour a moment is in, such as "2026-12-29T01". One database check is made in each. */
export const hourOf = (now: Date) => now.toISOString().slice(0, 13);
